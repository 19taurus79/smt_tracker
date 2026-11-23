"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import {
  Shield,
  Database,
  Users,
  Dumbbell,
  Flame,
  Activity,
  Search,
  Filter,
  ArrowUpDown,
  RefreshCw,
  Eye,
  Trash2,
  CheckCircle,
  Clock,
  ExternalLink,
  ChevronRight,
  Download,
  Key,
  Unlock,
  AlertCircle,
  FileJson,
  X,
  TrendingUp,
  Layers,
  Sparkles,
} from "lucide-react";
import { isCoachAccount, MASTER_COACH_CHAT_ID } from "@/lib/auth/roles";
import { callTelegramServerless } from "@/lib/tma/sync";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";

interface AdminStats {
  totalTrainees: number;
  activeTrainees: number;
  newLeads: number;
  pausedTrainees: number;
  totalWorkouts: number;
  workoutsLast24h: number;
  workoutsLast7d: number;
  totalTonnageKg: number;
  avgPower: number;
  avgScore: number;
  lastUpdated: string;
}

interface TraineeRecord {
  id: number;
  telegramId: number;
  username: string | null;
  firstName: string | null;
  coachId: string | null;
  currentMicrocycle: number;
  currentWorkout: number;
  totalWorkouts: number;
  weightKg: number;
  athleticScore: number;
  status: string;
  updatedAt: number | null;
  createdAt: number | null;
}

interface WorkoutLogRecord {
  id: number;
  traineeTelegramId: number;
  workoutNumber: number;
  microcycle: number;
  durationSeconds: number;
  tonnageKg: number;
  powerKgPerMin: number;
  athleticScore: number;
  exercisesJson: string | null;
  exercises: any[];
  notes: string | null;
  createdAt: number | null;
}

export default function AdminPage() {
  const [isAdminAuth, setIsAdminAuth] = useState<boolean>(false);
  const [adminPinInput, setAdminPinInput] = useState<string>("");
  const [authError, setAuthError] = useState<string>("");

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [trainees, setTrainees] = useState<TraineeRecord[]>([]);
  const [workoutLogs, setWorkoutLogs] = useState<WorkoutLogRecord[]>([]);

  // Navigation & tabs
  const [activeTab, setActiveTab] = useState<"trainees" | "workouts" | "analytics" | "raw">("trainees");

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sortField, setSortField] = useState<string>("updatedAt");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");

  // Exercise Inspector Modal
  const [selectedWorkout, setSelectedWorkout] = useState<WorkoutLogRecord | null>(null);
  const [selectedTrainee, setSelectedTrainee] = useState<TraineeRecord | null>(null);

  // Status Action Modal
  const [actionMessage, setActionMessage] = useState<string>("");

  // Check auth
  useEffect(() => {
    if (typeof window === "undefined") return;

    // 1. Check TMA auth
    const tg = (window as any).Telegram?.WebApp;
    const user = tg?.initDataUnsafe?.user;
    if (user && isCoachAccount(user.username, user.id)) {
      setIsAdminAuth(true);
      return;
    }

    // 2. Check session storage pin
    const savedPin = sessionStorage.getItem("smt_admin_pin");
    if (savedPin === "5480" || savedPin === "smt-admin-master-2026") {
      setIsAdminAuth(true);
    }
  }, []);

  const fetchDatabase = useCallback(async () => {
    setIsLoading(true);
    setActionMessage("");
    try {
      const pin = typeof window !== "undefined" ? sessionStorage.getItem("smt_admin_pin") || "5480" : "5480";
      const res = await callTelegramServerless("getAdminDatabase", {
        adminPin: pin,
        adminKey: "smt-admin-master-2026",
      });

      if (res && res.ok) {
        setStats(res.stats || null);
        setTrainees(res.trainees || []);
        setWorkoutLogs(res.workoutLogs || []);
      } else if (res?.error === "UNAUTHORIZED") {
        setAuthError("Неверный ключ доступа к базе данных.");
      }
    } catch (err) {
      console.error("[Admin] Error fetching database:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdminAuth) {
      fetchDatabase();
    }
  }, [isAdminAuth, fetchDatabase]);

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (adminPinInput.trim() === "5480" || adminPinInput.trim() === "smt-admin-master-2026") {
      sessionStorage.setItem("smt_admin_pin", adminPinInput.trim());
      setIsAdminAuth(true);
      setAuthError("");
    } else {
      setAuthError("Неверный PIN-код. Введите 5480 или обратитесь к главному тренеру.");
    }
  };

  const handleUpdateStatus = async (telegramId: number, newStatus: string) => {
    try {
      const pin = typeof window !== "undefined" ? sessionStorage.getItem("smt_admin_pin") || "5480" : "5480";
      await callTelegramServerless("adminUpdateTrainee", {
        adminPin: pin,
        adminKey: "smt-admin-master-2026",
        action: "update_status",
        telegramId,
        newStatus,
      });
      setActionMessage(`Статус атлета обновлен на: ${newStatus}`);
      fetchDatabase();
    } catch (err) {
      console.error("Error updating status:", err);
    }
  };

  const handleDeleteWorkout = async (workoutId: number) => {
    if (!confirm(`Вы уверены, что хотите удалить запись тренировки #${workoutId}?`)) return;
    try {
      const pin = typeof window !== "undefined" ? sessionStorage.getItem("smt_admin_pin") || "5480" : "5480";
      await callTelegramServerless("adminUpdateTrainee", {
        adminPin: pin,
        adminKey: "smt-admin-master-2026",
        action: "delete_workout",
        workoutId,
      });
      setSelectedWorkout(null);
      setActionMessage(`Тренировка #${workoutId} успешно удалена.`);
      fetchDatabase();
    } catch (err) {
      console.error("Error deleting workout:", err);
    }
  };

  const handleDownloadBackup = () => {
    const backupData = {
      exportedAt: new Date().toISOString(),
      stats,
      trainees,
      workoutLogs,
    };
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `smt_database_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Filtered & Sorted Trainees
  const filteredTrainees = useMemo(() => {
    let result = [...trainees];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (t) =>
          (t.firstName && t.firstName.toLowerCase().includes(q)) ||
          (t.username && t.username.toLowerCase().includes(q)) ||
          String(t.telegramId).includes(q)
      );
    }
    if (statusFilter !== "all") {
      result = result.filter((t) => t.status === statusFilter);
    }
    result.sort((a, b) => {
      let valA: any = a[sortField as keyof TraineeRecord] ?? 0;
      let valB: any = b[sortField as keyof TraineeRecord] ?? 0;
      if (typeof valA === "string") valA = valA.toLowerCase();
      if (typeof valB === "string") valB = valB.toLowerCase();
      if (valA < valB) return sortDirection === "asc" ? -1 : 1;
      if (valA > valB) return sortDirection === "asc" ? 1 : -1;
      return 0;
    });
    return result;
  }, [trainees, searchQuery, statusFilter, sortField, sortDirection]);

  // Filtered & Sorted Workouts
  const filteredWorkouts = useMemo(() => {
    let result = [...workoutLogs];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (w) =>
          String(w.traineeTelegramId).includes(q) ||
          String(w.workoutNumber).includes(q) ||
          (w.notes && w.notes.toLowerCase().includes(q))
      );
    }
    return result;
  }, [workoutLogs, searchQuery]);

  // Activity by day data for chart
  const activityChartData = useMemo(() => {
    const map = new Map<string, number>();
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400 * 1000);
      const key = `${d.getDate().toString().padStart(2, "0")}.${(d.getMonth() + 1).toString().padStart(2, "0")}`;
      map.set(key, 0);
    }

    (workoutLogs || []).forEach((w) => {
      if (!w.createdAt) return;
      const d = new Date(w.createdAt * 1000);
      const key = `${d.getDate().toString().padStart(2, "0")}.${(d.getMonth() + 1).toString().padStart(2, "0")}`;
      if (map.has(key)) {
        map.set(key, (map.get(key) || 0) + 1);
      }
    });

    return Array.from(map.entries()).map(([date, count]) => ({ date, count }));
  }, [workoutLogs]);

  const toggleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection("desc");
    }
  };

  const formatDate = (rawTimestamp?: number | string | null) => {
    if (!rawTimestamp) return "—";
    const ts = Number(rawTimestamp);
    if (isNaN(ts)) {
      const d = new Date(rawTimestamp);
      return isNaN(d.getTime())
        ? "—"
        : d.toLocaleString("ru-RU", {
            day: "2-digit",
            month: "2-digit",
            year: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          });
    }
    // Если ts > 10_000_000_000 (13 знаков) — это уже миллисекунды, иначе секунды
    const ms = ts > 10_000_000_000 ? ts : ts * 1000;
    const date = new Date(ms);
    return date.toLocaleString("ru-RU", {
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  // If not authenticated, render login PIN screen
  if (!isAdminAuth) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900/90 border border-emerald-500/30 rounded-2xl p-6 sm:p-8 backdrop-blur-xl shadow-2xl">
          <div className="flex items-center justify-center w-14 h-14 mx-auto rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 mb-4">
            <Shield className="w-8 h-8" />
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-center text-white mb-2 tracking-tight">
            Панель Администратора БД
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 text-center mb-6">
            Прямой доступ к таблицам SQLite Telegram Serverless (<code className="text-emerald-300">trainees</code>, <code className="text-emerald-300">workout_logs</code>).
          </p>

          <form onSubmit={handlePinSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                PIN-код или Мастер-ключ
              </label>
              <div className="relative">
                <Key className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={adminPinInput}
                  onChange={(e) => setAdminPinInput(e.target.value)}
                  placeholder="Введите PIN (например, 5480)"
                  className="w-full bg-slate-950/80 border border-white/10 rounded-xl pl-9 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                />
              </div>
            </div>

            {authError && (
              <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-xs text-red-400">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{authError}</span>
              </div>
            )}

            <button
              type="submit"
              className="w-full py-2.5 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold rounded-xl text-sm transition-all shadow-lg shadow-emerald-900/30 flex items-center justify-center gap-2"
            >
              <Unlock className="w-4 h-4" />
              Войти в админ-панель
            </button>
          </form>

          <div className="mt-6 pt-4 border-t border-white/5 flex items-center justify-between text-xs text-slate-500">
            <span>SMT-1 Cloud Core</span>
            <Link href="/" className="hover:text-slate-300 transition-colors">
              Вернуться в приложение →
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12 w-full">
      {/* Top Bar */}
      <div className="bg-slate-900/80 border border-white/10 rounded-2xl p-4 sm:p-6 backdrop-blur-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white shadow-lg shadow-emerald-500/20">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg sm:text-xl font-black text-white tracking-tight">
                  База данных СМТ-1
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                  SQLite Live
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Telegram Serverless Core • Хост: <code className="text-emerald-300">app8814128552.tgcloud.ai</code>
              </p>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <button
              onClick={() => fetchDatabase()}
              disabled={isLoading}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-bold text-slate-200 hover:text-white transition-all flex items-center gap-2 disabled:opacity-50"
              title="Обновить данные"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin text-emerald-400" : ""}`} />
              <span>Обновить</span>
            </button>

            <button
              onClick={handleDownloadBackup}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-bold text-slate-200 hover:text-white transition-all flex items-center gap-2"
              title="Скачать JSON бэкап базы данных"
            >
              <Download className="w-3.5 h-3.5 text-blue-400" />
              <span className="hidden sm:inline">Экспорт</span> JSON
            </button>

            <Link
              href="/coach"
              className="px-3.5 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-xs font-bold text-emerald-300 transition-all flex items-center gap-1.5"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Тренерская</span>
            </Link>
          </div>
        </div>

        {/* Action toast message */}
        {actionMessage && (
          <div className="mt-4 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs text-emerald-300 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-emerald-400" />
              <span>{actionMessage}</span>
            </div>
            <button onClick={() => setActionMessage("")} className="text-slate-400 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* KPI Cards Header (Responsive: 2 cols on mobile, 4 on desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-slate-900/60 border border-white/10 rounded-2xl p-3.5 sm:p-4 backdrop-blur-md">
          <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
            <span className="font-semibold">Атлеты</span>
            <Users className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-white">
            {stats?.totalTrainees ?? trainees.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1.5">
            <span className="text-emerald-400 font-bold">{stats?.activeTrainees ?? 0} активных</span>
            <span>•</span>
            <span className="text-amber-400">{stats?.newLeads ?? 0} лидов</span>
          </div>
        </div>

        <div className="bg-slate-900/60 border border-white/10 rounded-2xl p-3.5 sm:p-4 backdrop-blur-md">
          <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
            <span className="font-semibold">Тренировки</span>
            <Dumbbell className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-white">
            {stats?.totalWorkouts ?? workoutLogs.length}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1.5">
            <span className="text-emerald-400 font-bold">+{stats?.workoutsLast24h ?? 0} за 24ч</span>
            <span>•</span>
            <span>{stats?.workoutsLast7d ?? 0} за 7д</span>
          </div>
        </div>

        <div className="bg-slate-900/60 border border-white/10 rounded-2xl p-3.5 sm:p-4 backdrop-blur-md">
          <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
            <span className="font-semibold">Общий Тоннаж</span>
            <Flame className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-white">
            {stats?.totalTonnageKg
              ? `${(stats.totalTonnageKg / 1000).toFixed(1)} т`
              : "0 т"}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Сумма всех завершенных сессий
          </div>
        </div>

        <div className="bg-slate-900/60 border border-white/10 rounded-2xl p-3.5 sm:p-4 backdrop-blur-md">
          <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
            <span className="font-semibold">Athletic Power</span>
            <Activity className="w-4 h-4 text-purple-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-white">
            {stats?.avgPower ?? 0} <span className="text-xs font-normal text-slate-400">кг/мин</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Средний балл: <span className="text-purple-300 font-bold">{stats?.avgScore ?? 0} / 100</span>
          </div>
        </div>
      </div>

      {/* Segmented Control Tabs */}
      <div className="flex items-center gap-2 border-b border-white/10 pb-2 overflow-x-auto no-scrollbar">
        <button
          onClick={() => setActiveTab("trainees")}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center gap-2 shrink-0 ${
            activeTab === "trainees"
              ? "bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20"
              : "text-slate-400 hover:text-white hover:bg-slate-800/60"
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Таблица: Атлеты ({trainees.length})</span>
        </button>

        <button
          onClick={() => setActiveTab("workouts")}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center gap-2 shrink-0 ${
            activeTab === "workouts"
              ? "bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20"
              : "text-slate-400 hover:text-white hover:bg-slate-800/60"
          }`}
        >
          <Dumbbell className="w-4 h-4" />
          <span>Таблица: Тренировки ({workoutLogs.length})</span>
        </button>

        <button
          onClick={() => setActiveTab("analytics")}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center gap-2 shrink-0 ${
            activeTab === "analytics"
              ? "bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20"
              : "text-slate-400 hover:text-white hover:bg-slate-800/60"
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          <span className="hidden sm:inline">Графики &</span> Аналитика
        </button>

        <button
          onClick={() => setActiveTab("raw")}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center gap-2 shrink-0 ${
            activeTab === "raw"
              ? "bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20"
              : "text-slate-400 hover:text-white hover:bg-slate-800/60"
          }`}
        >
          <FileJson className="w-4 h-4" />
          <span>JSON Explorer</span>
        </button>
      </div>

      {/* TAB 1: TRAINEES TABLE */}
      {activeTab === "trainees" && (
        <div className="space-y-4">
          {/* Filter and Search Bar */}
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск по имени, @username или TG ID..."
                className="w-full bg-slate-900/80 border border-white/10 rounded-xl pl-9 pr-4 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
              <span className="text-xs text-slate-400 font-medium shrink-0">Статус:</span>
              {["all", "active", "new_lead", "paused", "blocked"].map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold capitalize transition-colors shrink-0 ${
                    statusFilter === st
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                      : "bg-slate-800/50 text-slate-400 hover:text-white border border-white/5"
                  }`}
                >
                  {st === "all" ? "Все" : st === "new_lead" ? "Новый лид" : st}
                </button>
              ))}
            </div>
          </div>

          {/* Desktop Full-featured Table (hidden on small mobile screens) */}
          <div className="hidden lg:block bg-slate-900/60 border border-white/10 rounded-2xl overflow-hidden backdrop-blur-md">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-950/80 text-slate-400 font-bold uppercase tracking-wider border-b border-white/10 select-none">
                  <tr>
                    <th onClick={() => toggleSort("id")} className="py-3 px-4 cursor-pointer hover:text-white">
                      <div className="flex items-center gap-1">
                        ID <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                    <th onClick={() => toggleSort("firstName")} className="py-3 px-4 cursor-pointer hover:text-white">
                      <div className="flex items-center gap-1">
                        Атлет <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                    <th onClick={() => toggleSort("telegramId")} className="py-3 px-4 cursor-pointer hover:text-white">
                      <div className="flex items-center gap-1">
                        Telegram ID <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                    <th onClick={() => toggleSort("status")} className="py-3 px-4 cursor-pointer hover:text-white">
                      <div className="flex items-center gap-1">
                        Статус <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                    <th onClick={() => toggleSort("currentMicrocycle")} className="py-3 px-4 cursor-pointer hover:text-white">
                      <div className="flex items-center gap-1">
                        Прогресс <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                    <th onClick={() => toggleSort("weightKg")} className="py-3 px-4 cursor-pointer hover:text-white">
                      <div className="flex items-center gap-1">
                        Вес (кг) <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                    <th onClick={() => toggleSort("athleticScore")} className="py-3 px-4 cursor-pointer hover:text-white">
                      <div className="flex items-center gap-1">
                        Score <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                    <th onClick={() => toggleSort("updatedAt")} className="py-3 px-4 cursor-pointer hover:text-white">
                      <div className="flex items-center gap-1">
                        Обновлен <ArrowUpDown className="w-3 h-3" />
                      </div>
                    </th>
                    <th className="py-3 px-4 text-right">Действия</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredTrainees.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 font-mono text-slate-500">#{t.id}</td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-white">{t.firstName || "Без имени"}</div>
                        {t.username ? (
                          <a
                            href={`https://t.me/${t.username}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-emerald-400 hover:underline flex items-center gap-1 text-[11px]"
                          >
                            @{t.username} <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        ) : (
                          <span className="text-[11px] text-slate-500">нет юзернейма</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-300 select-all">
                        {t.telegramId}
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={t.status}
                          onChange={(e) => handleUpdateStatus(t.telegramId, e.target.value)}
                          className="bg-slate-950 border border-white/10 rounded-lg px-2 py-1 text-xs font-semibold text-slate-200 focus:outline-none focus:border-emerald-500"
                        >
                          <option value="active">Active</option>
                          <option value="new_lead">New Lead</option>
                          <option value="paused">Paused</option>
                          <option value="blocked">Blocked</option>
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <span className="text-slate-200 font-semibold">
                          М{t.currentMicrocycle || 1} • Т{t.currentWorkout || 1}
                        </span>
                        <div className="text-[10px] text-slate-500">
                          Всего: {t.totalWorkouts || 0} сессий
                        </div>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-200">
                        {t.weightKg ? `${t.weightKg} кг` : "—"}
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-md font-bold text-[11px] bg-purple-500/10 text-purple-300 border border-purple-500/20">
                          {t.athleticScore || 70}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-400 text-[11px]">
                        {formatDate(t.updatedAt || t.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          onClick={() => setSelectedTrainee(t)}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors"
                        >
                          Детали
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredTrainees.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500">
                        Записей не найдено
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Card View (optimized, minimal, no horizontal overflow) */}
          <div className="lg:hidden space-y-2.5">
            {filteredTrainees.map((t) => (
              <div
                key={t.id}
                onClick={() => setSelectedTrainee(t)}
                className="bg-slate-900/70 border border-white/10 rounded-xl p-3 active:scale-[0.99] transition-all"
              >
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-white text-sm">
                      {t.firstName || `TG: ${t.telegramId}`}
                    </span>
                    {t.username && (
                      <span className="text-xs text-emerald-400">@{t.username}</span>
                    )}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      t.status === "active"
                        ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                        : t.status === "new_lead"
                        ? "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {t.status}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>
                    М{t.currentMicrocycle || 1} • Т{t.currentWorkout || 1} ({t.totalWorkouts || 0} тренировок)
                  </span>
                  <span className="font-semibold text-purple-300">Score: {t.athleticScore || 70}</span>
                </div>
              </div>
            ))}
            {filteredTrainees.length === 0 && (
              <div className="py-8 text-center text-slate-500 text-xs">
                Записей не найдено
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: WORKOUT LOGS TABLE */}
      {activeTab === "workouts" && (
        <div className="space-y-4">
          {/* Search bar */}
          <div className="max-w-md">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск по Telegram ID атлета или номеру тренировки..."
                className="w-full bg-slate-900/80 border border-white/10 rounded-xl pl-9 pr-4 py-2 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Desktop Workouts Table */}
          <div className="hidden lg:block bg-slate-900/60 border border-white/10 rounded-2xl overflow-hidden backdrop-blur-md">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-300">
                <thead className="bg-slate-950/80 text-slate-400 font-bold uppercase tracking-wider border-b border-white/10 select-none">
                  <tr>
                    <th className="py-3 px-4">ID</th>
                    <th className="py-3 px-4">Дата</th>
                    <th className="py-3 px-4">Атлет (TG ID)</th>
                    <th className="py-3 px-4">Сессия</th>
                    <th className="py-3 px-4">Время</th>
                    <th className="py-3 px-4">Тоннаж</th>
                    <th className="py-3 px-4">Мощность</th>
                    <th className="py-3 px-4">Score</th>
                    <th className="py-3 px-4">Упражнения</th>
                    <th className="py-3 px-4 text-right">Действия</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredWorkouts.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 font-mono text-slate-500">#{w.id}</td>
                      <td className="py-3 px-4 text-slate-300">{formatDate(w.createdAt)}</td>
                      <td className="py-3 px-4 font-mono text-emerald-400 select-all">
                        {w.traineeTelegramId}
                      </td>
                      <td className="py-3 px-4 font-bold text-white">
                        М{w.microcycle} • Тренировка #{w.workoutNumber}
                      </td>
                      <td className="py-3 px-4 text-slate-300">
                        {Math.floor(w.durationSeconds / 60)} мин
                      </td>
                      <td className="py-3 px-4 font-semibold text-amber-300">
                        {w.tonnageKg ? `${w.tonnageKg} кг` : "—"}
                      </td>
                      <td className="py-3 px-4 text-slate-300">
                        {w.powerKgPerMin ? `${w.powerKgPerMin} кг/мин` : "—"}
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded-md font-bold text-[11px] bg-purple-500/10 text-purple-300 border border-purple-500/20">
                          {w.athleticScore}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="text-slate-400 text-xs">
                          {Array.isArray(w.exercises) ? `${w.exercises.length} упр.` : "—"}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right space-x-2">
                        <button
                          onClick={() => setSelectedWorkout(w)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 text-xs font-semibold transition-colors"
                        >
                          Инспектор
                        </button>
                        <button
                          onClick={() => handleDeleteWorkout(w.id)}
                          className="px-2 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-semibold transition-colors"
                          title="Удалить тренировку"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredWorkouts.length === 0 && (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-500">
                        Записей тренировок не найдено
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Workouts Cards View */}
          <div className="lg:hidden space-y-2.5">
            {filteredWorkouts.map((w) => (
              <div
                key={w.id}
                onClick={() => setSelectedWorkout(w)}
                className="bg-slate-900/70 border border-white/10 rounded-xl p-3 active:scale-[0.99] transition-all"
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-bold text-white text-sm">
                    М{w.microcycle} • Тренировка #{w.workoutNumber}
                  </span>
                  <span className="text-amber-400 font-bold text-xs">
                    {w.tonnageKg ? `${w.tonnageKg} кг` : ""}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>TG: {w.traineeTelegramId}</span>
                  <span>{formatDate(w.createdAt)}</span>
                </div>
              </div>
            ))}
            {filteredWorkouts.length === 0 && (
              <div className="py-8 text-center text-slate-500 text-xs">
                Тренировок не найдено
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: DESKTOP ANALYTICS */}
      {activeTab === "analytics" && (
        <div className="space-y-6">
          <div className="bg-slate-900/60 border border-white/10 rounded-2xl p-4 sm:p-6 backdrop-blur-md">
            <h3 className="text-base font-bold text-white mb-4 flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-400" />
              Активность тренировок за последние 7 дней
            </h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={activityChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" />
                  <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#090d16",
                      border: "1px solid #ffffff20",
                      borderRadius: "12px",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="count" fill="#10b981" radius={[6, 6, 0, 0]} name="Тренировок" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: RAW SQLITE JSON EXPLORER */}
      {activeTab === "raw" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-300">Сырые структуры данных SQLite</h3>
            <button
              onClick={handleDownloadBackup}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Скачать JSON
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-slate-950/80 border border-white/10 rounded-xl p-4">
              <div className="text-xs font-bold text-emerald-400 mb-2 font-mono">
                Таблица `trainees` ({trainees.length} записей)
              </div>
              <pre className="text-[11px] font-mono text-slate-300 overflow-y-auto max-h-96 p-2 bg-slate-900/50 rounded-lg">
                {JSON.stringify(trainees, null, 2)}
              </pre>
            </div>

            <div className="bg-slate-950/80 border border-white/10 rounded-xl p-4">
              <div className="text-xs font-bold text-blue-400 mb-2 font-mono">
                Таблица `workout_logs` ({workoutLogs.length} записей)
              </div>
              <pre className="text-[11px] font-mono text-slate-300 overflow-y-auto max-h-96 p-2 bg-slate-900/50 rounded-lg">
                {JSON.stringify(workoutLogs, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: WORKOUT EXERCISES INSPECTOR */}
      {selectedWorkout && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-slate-900 border border-white/15 rounded-2xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <div>
                <h3 className="text-base sm:text-lg font-black text-white">
                  Инспектор тренировки #{selectedWorkout.workoutNumber} (Запись #{selectedWorkout.id})
                </h3>
                <p className="text-xs text-slate-400">
                  Атлет TG: <span className="text-emerald-400 font-mono">{selectedWorkout.traineeTelegramId}</span> • Микроцикл {selectedWorkout.microcycle} • {formatDate(selectedWorkout.createdAt)}
                </p>
              </div>
              <button
                onClick={() => setSelectedWorkout(null)}
                className="w-8 h-8 rounded-lg bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick stats grid */}
            <div className="grid grid-cols-3 gap-2 mb-4 text-center">
              <div className="bg-slate-950/60 p-2.5 rounded-xl border border-white/5">
                <div className="text-[10px] text-slate-400">Тоннаж</div>
                <div className="text-sm font-bold text-amber-300">{selectedWorkout.tonnageKg} кг</div>
              </div>
              <div className="bg-slate-950/60 p-2.5 rounded-xl border border-white/5">
                <div className="text-[10px] text-slate-400">Мощность</div>
                <div className="text-sm font-bold text-emerald-300">{selectedWorkout.powerKgPerMin} кг/мин</div>
              </div>
              <div className="bg-slate-950/60 p-2.5 rounded-xl border border-white/5">
                <div className="text-[10px] text-slate-400">Athletic Score</div>
                <div className="text-sm font-bold text-purple-300">{selectedWorkout.athleticScore} / 100</div>
              </div>
            </div>

            {/* Structured Exercises list */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                Выполненные упражнения ({selectedWorkout.exercises?.length || 0})
              </h4>
              {Array.isArray(selectedWorkout.exercises) && selectedWorkout.exercises.length > 0 ? (
                selectedWorkout.exercises.map((ex: any, idx: number) => {
                  const setsCount = ex.setsCount || (Array.isArray(ex.sets) ? ex.sets.length : 4);
                  const weightVal = ex.weight ?? (Array.isArray(ex.sets) ? ex.sets[0]?.weight ?? ex.sets[0]?.targetWeight : 0);
                  const repsVal = ex.reps ?? (Array.isArray(ex.sets) ? ex.sets[0]?.reps ?? ex.sets[0]?.targetReps : 10);
                  const blockLabel = ex.supersetLabel || ex.block || "Основной блок";

                  return (
                    <div key={idx} className="bg-slate-950/70 border border-white/5 rounded-xl p-3">
                      <div className="flex items-center justify-between text-xs font-bold text-white mb-2">
                        <div className="flex items-center gap-2">
                          <span className="w-5 h-5 rounded-md bg-emerald-500/20 text-emerald-400 text-[10px] flex items-center justify-center font-mono">
                            {idx + 1}
                          </span>
                          <span>{ex.name || ex.exerciseName || `Упражнение #${idx + 1}`}</span>
                        </div>
                        <span className="px-2 py-0.5 rounded text-[10px] bg-slate-800 text-slate-300 border border-white/10 font-normal">
                          {blockLabel}
                        </span>
                      </div>

                      {/* Summary Metrics */}
                      <div className="grid grid-cols-4 gap-2 text-center bg-slate-900/60 rounded-lg p-2 mb-2 text-[11px]">
                        <div>
                          <span className="text-[10px] text-slate-400 block">Вес</span>
                          <span className="font-bold text-amber-300">{weightVal} кг</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Повторы</span>
                          <span className="font-bold text-emerald-300">{repsVal} повт.</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Подходы</span>
                          <span className="font-bold text-white">{setsCount} сета</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Отдых СМТ</span>
                          <span className="font-bold text-blue-300">30 сек</span>
                        </div>
                      </div>

                      {/* Detailed Sets preview if array exists */}
                      {Array.isArray(ex.sets) && ex.sets.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-2 pt-2 border-t border-white/5">
                          {ex.sets.map((s: any, sIdx: number) => (
                            <span
                              key={sIdx}
                              className="px-2 py-0.5 rounded-md bg-slate-900 border border-white/10 text-[10px] font-mono text-slate-300"
                            >
                              Сет {sIdx + 1}: {s.actualWeight ?? s.weight ?? weightVal} кг × {s.actualReps ?? s.reps ?? repsVal}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="p-4 bg-slate-950/50 rounded-xl text-center text-xs text-slate-400 border border-dashed border-white/10">
                  Упражнения для этой тренировки не были детализированы при сохранении (пустой список упражнений).
                </div>
              )}

              {selectedWorkout.notes && (
                <div className="bg-slate-950/70 border border-white/5 rounded-xl p-3 text-xs">
                  <span className="text-slate-400 font-semibold block mb-1">Заметки атлета:</span>
                  <p className="text-slate-200">{selectedWorkout.notes}</p>
                </div>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-white/10 flex items-center justify-between">
              <button
                onClick={() => handleDeleteWorkout(selectedWorkout.id)}
                className="px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-semibold flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Удалить тренировку
              </button>
              <button
                onClick={() => setSelectedWorkout(null)}
                className="px-4 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-semibold"
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: TRAINEE DETAILS */}
      {selectedTrainee && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-white/15 rounded-2xl p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-4">
              <div>
                <h3 className="text-base sm:text-lg font-black text-white">
                  {selectedTrainee.firstName || "Профиль атлета"}
                </h3>
                <p className="text-xs text-slate-400">
                  Telegram ID: <span className="font-mono text-emerald-400 select-all">{selectedTrainee.telegramId}</span>
                </p>
              </div>
              <button
                onClick={() => setSelectedTrainee(null)}
                className="w-8 h-8 rounded-lg bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between py-1.5 border-b border-white/5">
                <span className="text-slate-400">Username:</span>
                <span className="font-semibold text-white">
                  {selectedTrainee.username ? `@${selectedTrainee.username}` : "Не указан"}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/5">
                <span className="text-slate-400">Статус:</span>
                <span className="font-bold text-emerald-400">{selectedTrainee.status}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/5">
                <span className="text-slate-400">Текущий прогресс:</span>
                <span className="font-semibold text-white">
                  Микроцикл {selectedTrainee.currentMicrocycle}, Тренировка {selectedTrainee.currentWorkout}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/5">
                <span className="text-slate-400">Всего тренировок:</span>
                <span className="font-semibold text-white">{selectedTrainee.totalWorkouts || 0}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/5">
                <span className="text-slate-400">Вес тела:</span>
                <span className="font-semibold text-white">
                  {selectedTrainee.weightKg ? `${selectedTrainee.weightKg} кг` : "—"}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/5">
                <span className="text-slate-400">Athletic Score:</span>
                <span className="font-bold text-purple-300">{selectedTrainee.athleticScore || 70} / 100</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-white/5">
                <span className="text-slate-400">Дата обновления:</span>
                <span className="text-slate-300">{formatDate(selectedTrainee.updatedAt || selectedTrainee.createdAt)}</span>
              </div>
            </div>

            {/* Quick status change buttons */}
            <div className="mt-5 pt-3 border-t border-white/10">
              <div className="text-xs text-slate-400 font-semibold mb-2">Быстрая смена статуса:</div>
              <div className="flex flex-wrap gap-2">
                {["active", "new_lead", "paused", "blocked"].map((st) => (
                  <button
                    key={st}
                    onClick={() => {
                      handleUpdateStatus(selectedTrainee.telegramId, st);
                      setSelectedTrainee(null);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      selectedTrainee.status === st
                        ? "bg-emerald-500 text-slate-950"
                        : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setSelectedTrainee(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-white text-xs font-semibold"
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
