"use client";

import {
  Archive,
  ArrowRight,
  CalendarPlus,
  Check,
  LinkSimple,
  PencilSimple,
} from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ActionMenu, MenuSeparator, MenuText, menuItemClass } from "@/components/ui/action-menu";
import { buttonClass } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { archiveClassAction } from "@/server/classes/actions";

/**
 * The class page's top actions. Copy link and Edit sit beside the "⋮" on wide screens; on phones
 * everything is in the menu. Next course and Archive show why they're off until they can be used.
 */
export function ClassMenu({
  classId,
  title,
  locale,
  shareUrl,
  canEdit,
  canAddSession,
  next,
  archive,
}: {
  classId: string;
  title: string;
  locale: string;
  /** The `/j/<id>` link while the class runs. */
  shareUrl: string | null;
  canEdit: boolean;
  canAddSession: boolean;
  /** Next course: open once the class is finished; otherwise the date it opens. */
  next: { open: true } | { open: false; hint: string } | null;
  /** Archive: allowed only with nobody in the class. */
  archive: { open: boolean } | null;
}) {
  const t = useTranslations("Admin.classes");
  const [copied, setCopied] = useState(false);
  const item = menuItemClass();
  const copy = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
  };
  const copyLabel = (
    <span aria-live="polite">{copied ? t("detail.shareCopied") : t("detail.share")}</span>
  );
  const CopyIcon = copied ? Check : LinkSimple;

  return (
    <div className="flex items-center gap-1">
      {shareUrl && (
        <button type="button" onClick={copy} className={buttonClass("quiet", "max-lg:hidden")}>
          <CopyIcon aria-hidden size={18} />
          {copyLabel}
        </button>
      )}
      {canEdit && (
        <Link
          href={`/admin/classes/${classId}/edit`}
          className={buttonClass("quiet", "max-lg:hidden")}
        >
          <PencilSimple aria-hidden size={18} />
          {t("detail.edit")}
        </Link>
      )}
      <ActionMenu label={t("detail.classActions")} title={title}>
        {() => (
          <>
            {shareUrl && (
              <li className="lg:hidden">
                <button type="button" onClick={copy} className={item}>
                  <CopyIcon aria-hidden size={22} className="text-brand" />
                  <MenuText label={copyLabel} hint={t("detail.shareHint")} />
                </button>
              </li>
            )}
            {canAddSession && (
              <li>
                <Link href={`/admin/classes/${classId}/makeup`} className={item}>
                  <CalendarPlus aria-hidden size={22} className="text-brand" />
                  <MenuText label={t("detail.addSession")} hint={t("detail.addSessionHint")} />
                </Link>
              </li>
            )}
            {canEdit && (
              <li className="lg:hidden">
                <Link href={`/admin/classes/${classId}/edit`} className={item}>
                  <PencilSimple aria-hidden size={22} className="text-brand" />
                  <MenuText label={t("detail.edit")} hint={t("detail.editHint")} />
                </Link>
              </li>
            )}
            {next && (
              <li>
                {next.open ? (
                  <Link href={`/admin/classes/new?from=${classId}`} className={item}>
                    <ArrowRight aria-hidden size={22} className="icon-directional text-brand" />
                    <MenuText label={t("detail.next")} />
                  </Link>
                ) : (
                  <button type="button" disabled className={item}>
                    <ArrowRight aria-hidden size={22} className="icon-directional text-brand" />
                    <MenuText label={t("detail.next")} hint={next.hint} />
                  </button>
                )}
              </li>
            )}
            {archive && (
              <>
                <MenuSeparator />
                <li>
                  <form action={archiveClassAction}>
                    <input type="hidden" name="id" value={classId} />
                    <input type="hidden" name="locale" value={locale} />
                    <button
                      type="submit"
                      disabled={!archive.open}
                      className={menuItemClass("danger")}
                    >
                      <Archive aria-hidden size={22} />
                      <MenuText
                        label={t("detail.archive")}
                        hint={archive.open ? undefined : t("detail.archiveLocked")}
                      />
                    </button>
                  </form>
                </li>
              </>
            )}
          </>
        )}
      </ActionMenu>
    </div>
  );
}
