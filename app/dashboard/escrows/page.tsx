"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useEscrowEvents } from "@/lib/websocket/use-escrow-events";
import { projectEscrowEvent, type EscrowRow } from "@/lib/escrow/event-projection";

export default function EscrowsPage() {
  const [rows, setRows] = useState<EscrowRow[]>([]);
  const rowsRef = useRef<EscrowRow[]>([]);

  const { status, lastEvent } = useEscrowEvents();

  useEffect(() => {
    if (!lastEvent) return;
    const next = projectEscrowEvent(rowsRef.current, lastEvent);
    rowsRef.current = next;
    setRows(next);
  }, [lastEvent]);

  const connectionLabel = useMemo(() => {
    switch (status) {
      case "open":
        return "Live";
      case "reconnecting":
        return "Reconnecting…";
      case "closed":
        return "Disconnected";
      default:
        return "Connecting…";
    }
  }, [status]);

  return (
    <main className="p-6">
      <header className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Escrows</h1>
        <span
          className="text-sm text-muted-foreground"
          data-testid="escrow-connection-status"
          aria-live="polite"
        >
          {connectionLabel}
        </span>
      </header>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No escrows yet.</p>
      ) : (
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th className="py-2">Escrow</th>
              <th className="py-2">Status</th>
              <th className="py-2">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} data-testid={`escrow-row-${row.id}`}>
                <td className="py-2">{row.id}</td>
                <td className="py-2">{row.status}</td>
                <td className="py-2">{row.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
