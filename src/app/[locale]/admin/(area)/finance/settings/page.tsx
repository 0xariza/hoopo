import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { SettingsForm } from "@/components/admin/finance/forms";
import { FinanceHeader } from "@/components/admin/finance/finance-header";
import { db } from "@/db";
import { requireTeacher } from "@/server/auth/current";
import { getSettings } from "@/server/billing/settings";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Admin.finance.settings");
  return { title: t("title") };
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={<div aria-hidden="true" className="h-96 animate-pulse rounded-card bg-mist" />}
    >
      <Settings />
    </Suspense>
  );
}

async function Settings() {
  const { teacherId } = await requireTeacher();
  const [t, settings] = await Promise.all([
    getTranslations("Admin.finance.settings"),
    getSettings(db, teacherId),
  ]);
  return (
    <div className="space-y-5">
      <FinanceHeader current="settings" title={t("title")} lead={t("lead")} />
      <div className="max-w-2xl">
        <SettingsForm settings={settings} />
      </div>
    </div>
  );
}
