import { supabase } from "./config.js";
import { initSession, logAudit } from "./auth-guard.js";
import { formatMoney } from "./formatters.js";

const ctx = await initSession({ allowedRoles: ["owner", "accounting"], pageTitle: "الخزنة" });
if (ctx) {
  document.getElementById("treasuryForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const row = {
      direction: document.getElementById("trDir").value,
      category: document.getElementById("trCat").value,
      amount: Number(document.getElementById("trAmount").value),
      description: document.getElementById("trDesc").value.trim(),
      created_by: ctx.profile.id,
    };
    const { data, error } = await supabase.from("treasury_transactions").insert(row).select().single();
    if (!error && data) {
      await logAudit(ctx.profile, "حركة خزنة", "treasury_transactions", data.id, row);
      e.target.reset();
      await loadTreasury();
    }
  });
  await loadTreasury();
}

async function loadTreasury() {
  const { data: txs = [] } = await supabase
    .from("treasury_transactions")
    .select("*")
    .order("tx_date", { ascending: true });

  let running = 0;
  let totalIn = 0;
  let totalOut = 0;

  const withBal = txs.map((t) => {
    const amt = Number(t.amount || 0);
    if (t.direction === "in") {
      running += amt;
      totalIn += amt;
    } else {
      running -= amt;
      totalOut += amt;
    }
    return { ...t, balanceAfter: running };
  });

  document.getElementById("trBalance").textContent = formatMoney(running);
  document.getElementById("trIn").textContent = formatMoney(totalIn);
  document.getElementById("trOut").textContent = formatMoney(totalOut);

  document.getElementById("treasuryBody").innerHTML = [...withBal].reverse().map((t) => `
    <tr>
      <td class="ltr-code">${new Date(t.tx_date).toLocaleString("ar-EG")}</td>
      <td><span class="badge ${t.direction === "in" ? "badge-success" : "badge-danger"}">${t.direction === "in" ? "داخل" : "خارج"}</span></td>
      <td>${t.description}</td>
      <td style="font-weight:700;color:${t.direction === "in" ? "var(--success)" : "var(--danger)"};">${formatMoney(t.amount)}</td>
      <td style="font-weight:700;">${formatMoney(t.balanceAfter)}</td>
    </tr>
  `).join("") || `<tr><td colspan="5" style="color:var(--muted);">لا توجد حركات.</td></tr>`;
}
