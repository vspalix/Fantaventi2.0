"use client";

import { useState } from "react";
import { AutoAlertsPanel, type AlertsSetup, type ReminderPreview } from "@/components/admin/AutoAlertsPanel";
import type { SurvivorAlertsSetup } from "@/components/admin/SurvivorAlertsPanel";
import { TelegramForm } from "@/components/admin/GameSettings";
import { InAppPanel, type InAppSetup } from "@/components/admin/InAppPanel";
import { MessageComposer, type MessageSetup } from "@/components/admin/MessageComposer";
import { MESSAGE_TABS, type MessageTab } from "@/lib/admin-messages";

export function MessagesDesk({ initialTab, send, inApp, reminder, alerts, survivor, telegram }: {
  initialTab: MessageTab;
  send: MessageSetup;
  inApp: InAppSetup;
  reminder: ReminderPreview | null;
  alerts: AlertsSetup | null;
  survivor: SurvivorAlertsSetup | null;
  telegram: string | null;
}) {
  const [tab, setTab] = useState<MessageTab>(initialTab);
  /** Le schede già aperte restano montate: cambiando scheda non si perde quello che si sta scrivendo. */
  const [opened, setOpened] = useState<MessageTab[]>([initialTab]);

  function open(next: MessageTab) {
    setTab(next);
    setOpened((current) => (current.includes(next) ? current : [...current, next]));
    // Ricaricando la pagina si torna sulla stessa scheda.
    window.history.replaceState(null, "", next === MESSAGE_TABS[0].id ? window.location.pathname : `?scheda=${next}`);
  }

  return (
    <div className="db gd adm">
      <div className="gd-tabs" role="tablist" aria-label="Sezioni dei messaggi">
        {MESSAGE_TABS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => open(item.id)}>{item.label}</button>
        ))}
      </div>
      {opened.includes("invia") ? <div className="adm-panel" role="tabpanel" hidden={tab !== "invia"}><MessageComposer setup={send} /></div> : null}
      {opened.includes("app") ? <div className="adm-panel" role="tabpanel" hidden={tab !== "app"}><InAppPanel setup={inApp} />{telegram === null ? null : <TelegramForm link={telegram} />}</div> : null}
      {opened.includes("automatici") ? <div className="adm-panel" role="tabpanel" hidden={tab !== "automatici"}><AutoAlertsPanel reminder={reminder} alerts={alerts} survivor={survivor} /></div> : null}
    </div>
  );
}
