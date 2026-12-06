"use client";

import { CalendarPlus, Check, LinkSimple, PencilSimple } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { chipClass } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

/** The class's own actions under its title: copy the share link, add a session, edit. */
export function ClassActions({
  classId,
  shareUrl,
  canEdit,
}: {
  classId: string;
  /** The `/j/<id>` link while the class runs. */
  shareUrl: string | null;
  canEdit: boolean;
}) {
  const t = useTranslations("Admin.classes");
  const [copied, setCopied] = useState(false);
  const chip = chipClass();
  const CopyIcon = copied ? Check : LinkSimple;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {shareUrl && (
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(shareUrl);
            setCopied(true);
          }}
          className={chip}
        >
          <CopyIcon aria-hidden size={18} />
          <span aria-live="polite">{copied ? t("detail.shareCopied") : t("detail.share")}</span>
        </button>
      )}
      {canEdit && (
        <>
          <Link href={`/admin/classes/${classId}/makeup`} className={chip}>
            <CalendarPlus aria-hidden size={18} />
            {t("detail.addSession")}
          </Link>
          <Link href={`/admin/classes/${classId}/edit`} className={chip}>
            <PencilSimple aria-hidden size={18} />
            {t("detail.edit")}
          </Link>
        </>
      )}
    </div>
  );
}
