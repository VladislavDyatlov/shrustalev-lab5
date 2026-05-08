// components/PopulationDynamics.tsx
"use client";

import React, { useState, useCallback, useMemo, memo } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

// ── Типы ──────────────────────────────────────────────
interface PopulationParams {
  b: number;
  d: number;
  N0: number;
  T: number;
}

interface TrajectoryPoint {
  time: number;
  N: number;
}

interface SimulationResult {
  trajectory: TrajectoryPoint[];
  averageLifespan: number | null;
  totalDeaths: number;
  truncated: boolean; // было ли ограничение из‑за слишком большой популяции
}

// ── Утилиты ──────────────────────────────────────────
const randomExponential = (rate: number): number =>
  -Math.log(Math.random()) / rate;

// ── Оптимизированная симуляция (Gillespie + прореживание) ──
const MAX_POINTS = 2000; // максимальное число точек на график
const MAX_POPULATION = 50000; // защита от бесконечного роста

function runSimulation({ b, d, N0, T }: PopulationParams): SimulationResult {
  if (!Number.isInteger(N0) || N0 <= 0) {
    throw new Error("N₀ должен быть положительным целым числом");
  }
  if (b < 0 || d < 0)
    throw new Error("Рождаемость и смертность не могут быть отрицательными");
  if (T <= 0) throw new Error("Горизонт времени должен быть положительным");

  const trajectory: TrajectoryPoint[] = [{ time: 0, N: N0 }];
  const lifespans: number[] = [];
  let t = 0;
  let N = N0;
  // Оптимизированное хранение времени рождений: массив + удаление за O(1) через swap с последним
  const birthTimes: number[] = new Array(N0).fill(0);
  const totalRatePerIndividual = b + d;

  if (totalRatePerIndividual === 0) {
    trajectory.push({ time: T, N });
    return {
      trajectory,
      averageLifespan: null,
      totalDeaths: 0,
      truncated: false,
    };
  }

  // Вспомогательная функция для прореживания: добавляем точку только если
  // количество точек не превысило лимит, и время достаточно отстоит от последней,
  // либо это последняя точка.
  const maybeAddPoint = (time: number, pop: number, isLast = false) => {
    if (trajectory.length >= MAX_POINTS && !isLast) return;
    const last = trajectory[trajectory.length - 1];
    // Если точек много, но разница во времени / численности всё же существенна — добавляем
    if (trajectory.length >= MAX_POINTS - 10) {
      if (Math.abs(time - last.time) < T / MAX_POINTS && pop === last.N) return;
    }
    trajectory.push({ time, N: pop });
  };

  while (t < T) {
    if (N === 0) {
      maybeAddPoint(T, 0, true);
      break;
    }
    if (N > MAX_POPULATION) {
      throw new Error(
        `Популяция превысила лимит ${MAX_POPULATION}. Слишком высокая рождаемость.`
      );
    }

    const dt = randomExponential(totalRatePerIndividual * N);
    if (t + dt > T) {
      maybeAddPoint(T, N, true);
      break;
    }

    t += dt;

    if (Math.random() * totalRatePerIndividual < b) {
      // Рождение
      N += 1;
      birthTimes.push(t);
    } else {
      // Смерть: выбираем случайную особь и удаляем через swap с последним элементом
      const idx = Math.floor(Math.random() * N);
      const lifespan = t - birthTimes[idx];
      lifespans.push(lifespan);
      // O(1) удаление: swap с последним и pop
      const lastBirth = birthTimes[N - 1];
      birthTimes[idx] = lastBirth;
      birthTimes.pop();
      N -= 1;
    }

    maybeAddPoint(t, N);
  }

  const totalDeaths = lifespans.length;
  const averageLifespan =
    totalDeaths > 0 ? lifespans.reduce((a, b) => a + b, 0) / totalDeaths : null;

  // Если точек слишком много, оставляем только ключевые (первую, последнюю и равномерную выборку)
  let finalTrajectory = trajectory;
  if (trajectory.length > MAX_POINTS) {
    const step = trajectory.length / MAX_POINTS;
    finalTrajectory = trajectory.filter(
      (_, idx) =>
        idx === 0 ||
        idx === trajectory.length - 1 ||
        Math.floor(idx % step) === 0
    );
  }

  return {
    trajectory: finalTrajectory,
    averageLifespan,
    totalDeaths,
    truncated: N > MAX_POPULATION,
  };
}

// ── Компонент формы (мемоизирован) ────────────────────
const ParametersForm = memo(function ParametersForm({
  params,
  onChange,
  onRun,
}: {
  params: PopulationParams;
  onChange: (p: PopulationParams) => void;
  onRun: () => void;
}) {
  const handleChange = useCallback(
    (field: keyof PopulationParams) =>
      (e: React.ChangeEvent<HTMLInputElement>) => {
        const raw = e.target.value;
        const value = field === "N0" ? parseInt(raw, 10) : parseFloat(raw);
        if (isNaN(value)) return;
        onChange({ ...params, [field]: value });
      },
    [params, onChange]
  );

  return (
    <div className="w-full max-w-md backdrop-blur-lg bg-white/80 dark:bg-gray-800/80 p-6 rounded-2xl shadow-2xl border border-white/20 dark:border-gray-700/50 transition-all duration-300 hover:shadow-indigo-500/20">
      <h2 className="text-xl font-bold bg-gradient-to-r from-indigo-600 to-purple-600 bg-clip-text text-transparent mb-6">
        Параметры модели
      </h2>
      <div className="grid grid-cols-2 gap-5">
        {[
          { field: "b" as const, label: "b (рождаемость)", step: 0.1, min: 0 },
          { field: "d" as const, label: "d (смертность)", step: 0.1, min: 0 },
          {
            field: "N0" as const,
            label: "N₀ (начальный размер)",
            step: 1,
            min: 1,
          },
          { field: "T" as const, label: "T (горизонт)", step: 0.1, min: 0.1 },
        ].map(({ field, label, step, min }) => (
          <div key={field}>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              {label}
            </label>
            <input
              type="number"
              step={step}
              min={min}
              value={params[field]}
              onChange={handleChange(field)}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/50 dark:text-white transition-colors outline-none"
            />
          </div>
        ))}
      </div>
      <button
        onClick={onRun}
        className="mt-6 w-full bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-semibold py-3 px-6 rounded-xl shadow-lg hover:shadow-xl transform hover:scale-[1.02] transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 dark:focus:ring-offset-gray-800"
      >
        <span className="flex items-center justify-center gap-2">
          <svg
            className="w-5 h-5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
            />
          </svg>
          Запустить моделирование
        </span>
      </button>
    </div>
  );
});

// ── Кастомный Tooltip ─────────────────────────────────
const CustomTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white/90 dark:bg-gray-800/90 backdrop-blur-md p-3 rounded-xl shadow-2xl border border-gray-200 dark:border-gray-700">
      <p className="text-sm font-medium text-gray-500 dark:text-gray-400">
        Время: {Number(label).toFixed(2)}
      </p>
      <p className="text-lg font-bold text-indigo-600 dark:text-indigo-400">
        Популяция: {payload[0].value}
      </p>
    </div>
  );
};

// ── Основной компонент ────────────────────────────────
export default function PopulationDynamics() {
  const [params, setParams] = useState<PopulationParams>({
    b: 0.5,
    d: 0.3,
    N0: 10,
    T: 50,
  });
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  const handleRun = useCallback(() => {
    setIsRunning(true);
    setError(null);
    // Запускаем симуляцию в микро-задаче, чтобы UI успел показать индикатор загрузки
    setTimeout(() => {
      try {
        const simResult = runSimulation(params);
        setResult(simResult);
      } catch (e: any) {
        setError(e.message);
        setResult(null);
      } finally {
        setIsRunning(false);
      }
    }, 0);
  }, [params]);

  const theoreticalLifespan = useMemo(
    () => (params.d > 0 ? (1 / params.d).toFixed(3) : "∞"),
    [params.d]
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/30 to-purple-50/50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 p-6 flex flex-col items-center gap-8 transition-colors">
      <h1 className="text-4xl font-extrabold text-center bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-500 bg-clip-text text-transparent animate-fade-in">
        Популяционная динамика
        <span className="block text-lg font-medium text-gray-500 dark:text-gray-400 mt-2">
          Процесс рождения и гибели
        </span>
      </h1>

      <ParametersForm params={params} onChange={setParams} onRun={handleRun} />

      {isRunning && (
        <div className="flex items-center gap-3 text-indigo-600 dark:text-indigo-400 animate-pulse">
          <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24">
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
              fill="none"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C6.477 0 0 6.477 0 12h4z"
            />
          </svg>
          <span className="text-sm font-medium">Моделирование...</span>
        </div>
      )}

      {error && (
        <div className="w-full max-w-md bg-red-50/90 dark:bg-red-900/30 backdrop-blur-lg border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 p-4 rounded-2xl shadow-lg flex items-start gap-3">
          <svg
            className="w-5 h-5 flex-shrink-0 mt-0.5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          <span className="text-sm">{error}</span>
        </div>
      )}

      {result && !isRunning && (
        <div className="w-full max-w-5xl backdrop-blur-lg bg-white/80 dark:bg-gray-800/80 p-6 rounded-2xl shadow-2xl border border-white/20 dark:border-gray-700/50 animate-fade-in-up">
          <h2 className="text-2xl font-bold text-gray-800 dark:text-gray-100 mb-6">
            Траектория популяции
          </h2>
          <div className="w-full h-72 sm:h-96">
            <ResponsiveContainer>
              <LineChart
                data={result.trajectory}
                margin={{ top: 5, right: 30, left: 20, bottom: 5 }}
              >
                <defs>
                  <linearGradient id="colorPop" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  dataKey="time"
                  type="number"
                  domain={[0, params.T]}
                  tick={{ fontSize: 12 }}
                  stroke="#94a3b8"
                />
                <YAxis
                  allowDecimals={false}
                  domain={[0, "auto"]}
                  tick={{ fontSize: 12 }}
                  stroke="#94a3b8"
                />
                <Tooltip content={<CustomTooltip />} />
                <Legend
                  wrapperStyle={{ paddingTop: 10 }}
                  formatter={() => (
                    <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                      Размер популяции Nₜ
                    </span>
                  )}
                />
                <Line
                  type="stepAfter"
                  dataKey="N"
                  stroke="#6366f1"
                  strokeWidth={3}
                  dot={false}
                  activeDot={{ r: 5, strokeWidth: 2 }}
                  fill="url(#colorPop)"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-6">
            <div className="bg-indigo-50/70 dark:bg-indigo-900/20 p-4 rounded-xl border border-indigo-100 dark:border-indigo-800">
              <p className="text-sm text-indigo-600 dark:text-indigo-300 font-medium">
                Средняя продолжительность жизни (симуляция)
              </p>
              <p className="text-2xl font-bold text-indigo-900 dark:text-indigo-100 mt-1">
                {result.averageLifespan !== null
                  ? result.averageLifespan.toFixed(3)
                  : "—"}
              </p>
            </div>
            <div className="bg-purple-50/70 dark:bg-purple-900/20 p-4 rounded-xl border border-purple-100 dark:border-purple-800">
              <p className="text-sm text-purple-600 dark:text-purple-300 font-medium">
                Теоретическая средняя продолжительность (1/d)
              </p>
              <p className="text-2xl font-bold text-purple-900 dark:text-purple-100 mt-1">
                {theoreticalLifespan}
              </p>
            </div>
          </div>
          <div className="mt-4 text-center text-sm text-gray-500 dark:text-gray-400">
            Всего смертей зафиксировано: {result.totalDeaths}
            {result.truncated && (
              <span className="block text-amber-600 dark:text-amber-400 mt-1">
                ⚠️ Траектория была сокращена из‑за слишком большой популяции.
              </span>
            )}
          </div>
        </div>
      )}

      {!result && !error && !isRunning && (
        <div className="text-center text-gray-400 dark:text-gray-500 animate-pulse">
          <svg
            className="w-12 h-12 mx-auto mb-3 opacity-50"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
            />
          </svg>
          <p className="text-sm">Задайте параметры и запустите моделирование</p>
        </div>
      )}
    </div>
  );
}
