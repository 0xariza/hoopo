"use client";

import { CalendarPlus, Check, LinkSimple, PencilSimple } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { iconButtonClass } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

/** The class's own actions beside its title, as icon buttons: copy the share link, add a session, edit. */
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
  const icon = iconButtonClass();
  const CopyIcon = copied ? Check : LinkSimple;
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {shareUrl && (
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(shareUrl);
            setCopied(true);
          }}
          title={t("detail.share")}
          className={icon}
        >
          <CopyIcon aria-hidden size={22} />
          <span aria-live="polite" className="sr-only">
            {copied ? t("detail.shareCopied") : t("detail.share")}
          </span>
        </button>
      )}
      {canEdit && (
        <>
          <Link
            href={`/admin/classes/${classId}/makeup`}
            className={icon}
            title={t("detail.addSession")}
          >
            <CalendarPlus aria-hidden size={22} />
            <span className="sr-only">{t("detail.addSession")}</span>
          </Link>
          <Link href={`/admin/classes/${classId}/edit`} className={icon} title={t("detail.edit")}>
            <PencilSimple aria-hidden size={22} />
            <span className="sr-only">{t("detail.edit")}</span>
          </Link>
        </>
      )}
    </div>
  );
}
