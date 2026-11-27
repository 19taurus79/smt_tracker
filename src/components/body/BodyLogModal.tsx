"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Ruler, Save } from "lucide-react";
import { BodyMeasurement } from "@/types/body";
import { useBodyStore } from "@/lib/store/useBodyStore";
import { useSettingsStore } from "@/lib/store/useSettingsStore";
import { syncMeasurement } from "@/lib/tma/sync";
import { Dialog, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTranslation } from "@/lib/i18n";

interface BodyLogModalProps {
  open?: boolean;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onClose?: () => void;
  initialData?: BodyMeasurement | null;
}

export function BodyLogModal({
  open,
  isOpen,
  onOpenChange,
  onClose,
  initialData,
}: BodyLogModalProps) {
  const { addMeasurement, updateMeasurement } = useBodyStore();
  const { t } = useTranslation();

  const isModalOpen = open ?? isOpen ?? false;
  const handleClose = useCallback(() => {
    onOpenChange?.(false);
    onClose?.();
  }, [onOpenChange, onClose]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const backButton = window.Telegram?.WebApp?.BackButton;
    if (!backButton) return;

    if (isModalOpen) {
      backButton.show();
      const handleBack = () => handleClose();
      backButton.onClick(handleBack);
      return () => {
        backButton.offClick(handleBack);
        backButton.hide();
      };
    }
    backButton.hide();
  }, [isModalOpen, handleClose]);

  const handleSave = (payload: Omit<BodyMeasurement, "id">) => {
    let savedId = initialData?.id;
    if (initialData) {
      updateMeasurement(initialData.id, payload);
    } else {
      const created = addMeasurement(payload);
      savedId = created.id;
    }

    // Sync measurement to Telegram Serverless SQLite
    try {
      const settings = useSettingsStore.getState();
      const telegramId =
        settings.linkedTelegramUser?.id || window.Telegram?.WebApp?.initDataUnsafe?.user?.id;
      void syncMeasurement({
        id: savedId,
        clientId: savedId,
        ...payload,
        telegramId: telegramId ? Number(telegramId) : undefined,
        name: settings.traineeName || settings.linkedTelegramUser?.firstName,
        username: settings.linkedTelegramUser?.username,
      });
    } catch {}

    handleClose();
  };

  return (
    <Dialog open={isModalOpen} onOpenChange={(val) => { if (!val) handleClose(); else onOpenChange?.(true); }}>
      <DialogHeader className="shrink-0 mb-1">
        <DialogTitle onClose={handleClose}>
          <div className="flex items-center gap-2">
            <Ruler className="h-6 w-6 text-emerald-400 shrink-0" />
            <span className="truncate">{initialData ? t.body.editRecord : t.body.addRecord}</span>
          </div>
        </DialogTitle>
        <DialogDescription>
          {t.body.subtitle}
        </DialogDescription>
      </DialogHeader>

      {isModalOpen && (
        <BodyLogForm
          key={`${initialData?.id ?? "new"}`}
          initialData={initialData}
          onSave={handleSave}
        />
      )}
    </Dialog>
  );
}

function BodyLogForm({
  initialData,
  onSave,
}: {
  initialData?: BodyMeasurement | null;
  onSave: (payload: Omit<BodyMeasurement, "id">) => void;
}) {
  const { t } = useTranslation();
  const [date, setDate] = useState(
    () => initialData?.date || new Date().toISOString().split("T")[0]
  );
  const [weightKg, setWeightKg] = useState(
    () => (initialData?.weightKg ? String(initialData.weightKg) : "80.0")
  );
  const [chestCm, setChestCm] = useState(
    () => (initialData?.chestCm ? String(initialData.chestCm) : "")
  );
  const [waistCm, setWaistCm] = useState(
    () => (initialData?.waistCm ? String(initialData.waistCm) : "")
  );
  const [hipsCm, setHipsCm] = useState(
    () => (initialData?.hipsCm ? String(initialData.hipsCm) : "")
  );
  const [bicepsCm, setBicepsCm] = useState(
    () => (initialData?.bicepsCm ? String(initialData.bicepsCm) : "")
  );
  const [thighCm, setThighCm] = useState(
    () => (initialData?.thighCm ? String(initialData.thighCm) : "")
  );
  const [notes, setNotes] = useState(() => initialData?.notes || "");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      date,
      weightKg: parseFloat(weightKg) || 0,
      chestCm: chestCm ? parseFloat(chestCm) : undefined,
      waistCm: waistCm ? parseFloat(waistCm) : undefined,
      hipsCm: hipsCm ? parseFloat(hipsCm) : undefined,
      bicepsCm: bicepsCm ? parseFloat(bicepsCm) : undefined,
      thighCm: thighCm ? parseFloat(thighCm) : undefined,
      notes: notes.trim() || undefined,
    });
  };

  return (
      <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
        {/* Scrollable Fields */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pr-1 py-1">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-300">{t.body.date}</label>
              <Input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-300">
                {t.body.weight} ({t.common.kg}) <span className="text-emerald-400">*</span>
              </label>
              <Input
                type="number"
                step="0.1"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                placeholder="80.0"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">{t.body.waist} (см)</label>
              <Input
                type="number"
                step="0.5"
                value={waistCm}
                onChange={(e) => setWaistCm(e.target.value)}
                placeholder="84"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">{t.body.chest} (см)</label>
              <Input
                type="number"
                step="0.5"
                value={chestCm}
                onChange={(e) => setChestCm(e.target.value)}
                placeholder="104"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">{t.body.biceps} (см)</label>
              <Input
                type="number"
                step="0.5"
                value={bicepsCm}
                onChange={(e) => setBicepsCm(e.target.value)}
                placeholder="38"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">{t.body.hips} (см)</label>
              <Input
                type="number"
                step="0.5"
                value={hipsCm}
                onChange={(e) => setHipsCm(e.target.value)}
                placeholder="98"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400">{t.body.thigh} (см)</label>
              <Input
                type="number"
                step="0.5"
                value={thighCm}
                onChange={(e) => setThighCm(e.target.value)}
                placeholder="59"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-300">{t.body.notes}</label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="..."
            />
          </div>
        </div>

        {/* Fixed Action Footer */}
        <div className="pt-2.5 border-t border-white/10 shrink-0">
          <Button variant="accent" size="lg" type="submit" className="w-full font-bold">
            <Save className="h-4 w-4 mr-2" />
            <span>{t.common.save}</span>
          </Button>
        </div>
      </form>
  );
}
