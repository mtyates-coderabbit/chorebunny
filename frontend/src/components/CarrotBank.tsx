"use client";

import { useState } from "react";
import { useAdjustments, useCreateAdjustment } from "@/hooks/useAdjustments";
import { useBalance } from "@/hooks/useBalance";
import { useChildren } from "@/hooks/useChildren";
import { useCreatePayout, usePayouts } from "@/hooks/usePayouts";
import { useSettings } from "@/hooks/useSettings";
import type { Child } from "@/lib/types";

function centsFor(carrots: number, rate: number): number {
  return Math.floor((carrots * 200 + rate) / (2 * rate));
}

function PayoutSection({ child }: { child: Child }) {
  const { data: settings } = useSettings();
  const { data: history } = usePayouts(child.id);
  const payout = useCreatePayout(child.id);
  const [carrots, setCarrots] = useState("");
  const [note, setNote] = useState("");

  const count = Number(carrots);
  const valid = Number.isInteger(count) && count > 0;
  const preview = valid && settings ? (centsFor(count, settings.carrots_per_dollar) / 100).toFixed(2) : null;

  return (
    <div className="border-t border-gray-100 pt-3 space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-bold text-gray-600">💵 Allowance payouts</h4>
        {history && (
          <p className="text-xs text-gray-500">Lifetime paid: ${history.lifetime_dollars.toFixed(2)}</p>
        )}
      </div>
      <div className="flex gap-2 flex-wrap items-center">
        <input
          type="number"
          min={1}
          aria-label={`Carrots to cash out for ${child.name}`}
          placeholder="🥕"
          className="w-20 border border-gray-200 rounded-xl px-3 py-2 text-sm"
          value={carrots}
          onChange={(e) => {
            payout.reset();
            setCarrots(e.target.value);
          }}
        />
        <span className="text-sm font-semibold text-green-700 w-16">{preview ? `= $${preview}` : ""}</span>
        <input
          aria-label={`Payout note for ${child.name}`}
          placeholder="Note (optional)"
          maxLength={200}
          className="flex-1 min-w-32 border border-gray-200 rounded-xl px-3 py-2 text-sm"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <button
          type="button"
          disabled={!valid || payout.isPending}
          onClick={() =>
            payout.mutate(
              { carrots: count, note: note.trim() },
              {
                onSuccess: () => {
                  setCarrots("");
                  setNote("");
                },
              }
            )
          }
          className="bg-orange-400 hover:bg-orange-500 text-white font-bold text-sm rounded-xl px-3 py-2 disabled:opacity-50"
        >
          Record payout
        </button>
      </div>
      {payout.isError && (
        <p role="alert" className="text-sm text-red-500">
          {payout.error.message.includes("409") ? "That's more carrots than the balance." : "Couldn't record that payout."}
        </p>
      )}
      {history && history.payouts.length > 0 && (
        <ul aria-label={`Payout history for ${child.name}`} className="space-y-1 text-sm">
          {history.payouts.map((p) => (
            <li key={p.id} className="flex gap-2">
              <span className="text-gray-400 w-24">{p.payout_date}</span>
              <span className="font-semibold text-green-700">${p.dollars.toFixed(2)}</span>
              <span className="text-gray-500">({p.carrots} 🥕)</span>
              {p.note && <span className="flex-1 text-gray-600 truncate">{p.note}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ChildBankCard({ child }: { child: Child }) {
  const { data: balance } = useBalance(child.id);
  const { data: adjustments = [] } = useAdjustments(child.id);
  const adjust = useCreateAdjustment(child.id);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");

  const submit = (sign: 1 | -1) => {
    const value = Number(amount);
    if (!Number.isInteger(value) || value <= 0 || !reason.trim()) return;
    adjust.mutate(
      { amount: sign * value, reason: reason.trim() },
      {
        onSuccess: () => {
          setAmount("");
          setReason("");
        },
      }
    );
  };

  return (
    <section aria-label={`${child.name}'s carrots`} className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-bold text-gray-700">{child.avatar} {child.name}</h3>
        {balance && (
          <p className="text-sm font-semibold text-orange-600">
            {balance.current_balance} 🥕 · ${balance.dollar_value.toFixed(2)}
          </p>
        )}
      </div>
      <div className="flex gap-2 flex-wrap">
        <input
          type="number"
          min={1}
          max={1000}
          aria-label={`Carrots to adjust for ${child.name}`}
          placeholder="🥕"
          className="w-20 border border-gray-200 rounded-xl px-3 py-2 text-sm"
          value={amount}
          onChange={(e) => {
            adjust.reset();
            setAmount(e.target.value);
          }}
        />
        <input
          aria-label={`Reason for ${child.name}`}
          placeholder="Reason (required)"
          maxLength={100}
          className="flex-1 min-w-40 border border-gray-200 rounded-xl px-3 py-2 text-sm"
          value={reason}
          onChange={(e) => {
            adjust.reset();
            setReason(e.target.value);
          }}
        />
        <button
          type="button"
          onClick={() => submit(1)}
          disabled={adjust.isPending}
          className="bg-green-400 text-white font-bold text-sm rounded-xl px-3 py-2 disabled:opacity-50"
        >
          Add
        </button>
        <button
          type="button"
          onClick={() => submit(-1)}
          disabled={adjust.isPending}
          className="text-sm text-gray-600 font-semibold rounded-xl px-3 py-2 border border-gray-200 disabled:opacity-50"
        >
          Deduct
        </button>
      </div>
      {adjust.isError && (
        <p role="alert" className="text-sm text-red-500">
          {adjust.error.message.includes("409") ? "That would take the balance below zero." : "Couldn't save that adjustment."}
        </p>
      )}
      {adjustments.length > 0 && (
        <ul aria-label={`Recent adjustments for ${child.name}`} className="space-y-1 text-sm">
          {adjustments.map((a) => (
            <li key={a.id} className="flex gap-2">
              <span className={`font-bold w-12 text-right ${a.amount > 0 ? "text-green-600" : "text-red-500"}`}>
                {a.amount > 0 ? `+${a.amount}` : a.amount}
              </span>
              <span className="flex-1 text-gray-700">{a.reason}</span>
              <span className="text-gray-400">{new Date(a.created_at + "Z").toLocaleDateString()}</span>
            </li>
          ))}
        </ul>
      )}
      <PayoutSection child={child} />
    </section>
  );
}

/** Parent admin carrot bank: each child's balance with manual add/deduct adjustments, allowance payouts, and their recent history. */
export function CarrotBank() {
  const { data: children = [] } = useChildren();
  if (children.length === 0) return null;
  return (
    <div className="max-w-2xl mx-auto px-6 py-6 space-y-4">
      <h2 className="text-xl font-extrabold text-gray-800">🏦 Carrot bank</h2>
      {children.map((child) => (
        <ChildBankCard key={child.id} child={child} />
      ))}
    </div>
  );
}
