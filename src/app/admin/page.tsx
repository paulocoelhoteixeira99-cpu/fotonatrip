"use client";

import { useEffect, useState, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { formatPrice } from "@/lib/cart";
import {
  DollarSign,
  TrendingUp,
  Users,
  ImageIcon,
  CalendarDays,
  ShoppingBag,
  Loader2,
  LogOut,
  ShieldCheck,
  Camera,
  Home,
  LayoutDashboard,
  BarChart3,
  Globe,
  UserPlus,
  Eye,
  MousePointerClick,
  Monitor,
  Smartphone,
  ArrowUpRight,
  ExternalLink,
  Tag,
  Plus,
  Trash2,
  Power,
  Check,
  Wallet,
  Download,
  Receipt,
  ScanFace,
  Mail,
  Send,
} from "lucide-react";

// ─── Types ──────────────────────────────────────────────────

type Tab = "overview" | "sales" | "growth" | "traffic" | "coupons" | "payouts" | "financeiro";
type Period = "all" | "month" | "week" | "custom";

interface OverviewStats {
  totals: {
    revenue_cents: number;
    platform_fee_cents: number;
    photographer_payout_cents: number;
    orders_count: number;
    events_count: number;
    photos_count: number;
    users_count: number;
    photographers_count: number;
    clients_count: number;
    avg_ticket_cents: number;
  };
  photographer_breakdown: {
    id: string;
    name: string;
    revenue_cents: number;
    platform_fee_cents: number;
    payout_cents: number;
    items_sold: number;
  }[];
  recent_orders: {
    id: string;
    client_email: string;
    total_cents: number;
    platform_fee_cents: number;
    photographer_name: string;
    coupon_code: string | null;
    discount_cents: number;
    photo_count: number;
    event_name: string | null;
    event_id: string | null;
    created_at: string;
  }[];
}

interface EventSale {
  id: string;
  title: string;
  photographer: string;
  photo_count: number;
  price_cents: number;
  status: string;
  items_sold: number;
  orders_count: number;
  revenue_cents: number;
  platform_fee_cents: number;
}

interface GrowthData {
  daily_growth: { date: string; clients: number; photographers: number }[];
  cumulative_growth: { date: string; total_clients: number; total_photographers: number }[];
  monthly_revenue?: { month: string; revenue_cents: number; platform_fee_cents: number; orders_count: number }[];
  hourly_sales?: { hour: string; revenue_cents: number; orders_count: number; platform_fee_cents: number }[];
}

interface TrafficData {
  daily_views: { date: string; views: number; sessions: number }[];
  top_pages: { path: string; count: number }[];
  browsers: { name: string; views: number; sessions: number }[];
  devices: { name: string; count: number }[];
  referrers: { source: string; count: number }[];
  event_conversion: {
    event_id: string;
    title: string;
    views: number;
    visitors: number;
    orders: number;
    conversion_rate: number;
  }[];
  user_agents: {
    raw: string;
    browser: string;
    device: string;
    os: string;
    sessions: number;
    views: number;
    last_seen: string;
  }[];
  face_searches: {
    event_id: string;
    title: string;
    searches: number;
    unique_users: number;
    avg_results: number;
  }[];
  totals: { views: number; sessions: number; bot_views?: number; face_searches?: number };
}

interface Coupon {
  id: string;
  code: string;
  discount_type: "percentage" | "fixed";
  discount_value: number;
  min_order_cents: number | null;
  max_uses: number | null;
  max_photos: number | null;
  used_photos: number;
  used_count: number;
  active: boolean;
  expires_at: string | null;
  created_at: string;
}

interface FinanceiroData {
  costs: { id: number; amount_cents: number; category: string; created_at: string }[];
  monthly_summary: { month: string; revenue_cents: number; costs_cents: number; balance_cents: number }[];
  totals: { revenue_cents: number; costs_cents: number; balance_cents: number };
}

// ─── Helpers ────────────────────────────────────────────────

function StatCard({
  icon: Icon,
  label,
  value,
  accent,
  sub,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  accent: string;
  sub?: string;
}) {
  return (
    <div className="glass rounded-2xl p-5">
      <div className="flex items-center gap-2 mb-3">
        <Icon className={`w-5 h-5 ${accent}`} />
        <span className="text-xs text-muted">{label}</span>
      </div>
      <p className={`text-2xl font-bold ${accent}`}>{value}</p>
      {sub && <p className="text-xs text-muted mt-1">{sub}</p>}
    </div>
  );
}

function MiniBar({ value, max, color = "bg-primary" }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.max((value / max) * 100, value > 0 ? 4 : 0) : 0;
  return (
    <div className="w-full bg-white/5 rounded-full h-2">
      <div className={`${color} rounded-full h-2 transition-all`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function formatDateFull(d: string) {
  return new Date(d).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

// ─── Bar Chart Component ────────────────────────────────────

function BarChart({
  data,
  bars,
  labelKey,
  height = 160,
  showValues = false,
  formatValue,
  formatLabel,
  aggregateMode = "sum",
}: {
  data: Record<string, unknown>[];
  bars: { key: string; color: string; label: string }[];
  labelKey: string;
  height?: number;
  showValues?: boolean;
  formatValue?: (val: number) => string;
  formatLabel?: (val: string, isLast: boolean) => string;
  aggregateMode?: "sum" | "last";
}) {
  if (data.length === 0) return <p className="text-muted text-sm text-center py-8">Sem dados ainda.</p>;

  // Show at most ~30 groups — aggregate skipped entries into each bucket
  const step = Math.max(1, Math.floor(data.length / 30));
  const filtered: Record<string, unknown>[] = [];
  for (let i = 0; i < data.length; i += step) {
    const end = Math.min(i + step, data.length);
    if (aggregateMode === "last") {
      // For cumulative data, take the last entry in the bucket
      filtered.push({ ...data[end - 1] });
    } else {
      // For daily data, sum all entries in the bucket
      const bucket = { ...data[i] };
      for (let j = i + 1; j < end; j++) {
        for (const b of bars) {
          (bucket[b.key] as number) = ((bucket[b.key] as number) || 0) + ((data[j][b.key] as number) || 0);
        }
      }
      filtered.push(bucket);
    }
  }
  // Ensure last entry is always included
  const lastDate = (data[data.length - 1][labelKey] as string);
  const filteredLastDate = (filtered[filtered.length - 1][labelKey] as string);
  if (filteredLastDate !== lastDate) {
    filtered.push({ ...data[data.length - 1] });
  }

  const maxVal = Math.max(
    ...filtered.flatMap((d) => bars.map((b) => (d[b.key] as number) || 0)),
    1
  );

  const fmtVal = formatValue || ((v: number) => String(v));

  const barAreaH = height - 28;

  return (
    <div>
      <div className="flex items-center gap-4 mb-3">
        {bars.map((b) => (
          <div key={b.key} className="flex items-center gap-1.5">
            <div className={`w-2.5 h-2.5 rounded-sm ${b.color}`} />
            <span className="text-xs text-muted">{b.label}</span>
          </div>
        ))}
      </div>
      <div className="flex items-end gap-[2px] overflow-x-auto pb-1" style={{ minHeight: height }}>
        {filtered.map((d, i) => {
          const dateStr = d[labelKey] as string;
          const isLast = i === filtered.length - 1;
          const dd = dateStr.slice(8, 10);
          const mm = dateStr.slice(5, 7);
          return (
            <div key={dateStr} className="flex flex-col items-center gap-0.5 flex-1 min-w-[18px]">
              <div className="w-full flex items-end gap-[1px]" style={{ height: barAreaH }}>
                {bars.map((b) => {
                  const val = (d[b.key] as number) || 0;
                  const pct = Math.max((val / maxVal) * 100, val > 0 ? 6 : 2);
                  return (
                    <div key={b.key} className="flex-1 flex flex-col items-center justify-end" style={{ height: "100%" }}>
                      {showValues && val > 0 && (
                        <span className="text-[14px] text-muted whitespace-nowrap leading-none mb-0.5">
                          {fmtVal(val)}
                        </span>
                      )}
                      <div
                        className={`w-full rounded-t transition-colors ${val > 0 ? b.color : "bg-white/5"} hover:opacity-80`}
                        style={{ height: `${pct}%` }}
                        title={`${b.label}: ${fmtVal(val)}`}
                      />
                    </div>
                  );
                })}
              </div>
              <span className={`text-[8px] whitespace-nowrap ${isLast ? "text-primary font-semibold" : "text-muted"}`}>
                {formatLabel ? formatLabel(dateStr, isLast) : (isLast ? "Hoje" : `${dd}/${mm}`)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Main Component ─────────────────────────────────────────

export default function AdminPage() {
  const [authorized, setAuthorized] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [period, setPeriod] = useState<Period>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");

  // Tab data
  const [overviewData, setOverviewData] = useState<OverviewStats | null>(null);
  const [salesData, setSalesData] = useState<{ event_sales: EventSale[] } | null>(null);
  const [growthData, setGrowthData] = useState<GrowthData | null>(null);
  const [trafficData, setTrafficData] = useState<TrafficData | null>(null);
  const [couponsData, setCouponsData] = useState<Coupon[]>([]);
  const [payoutsData, setPayoutsData] = useState<{
    batches: any[];
    total_pending_cents: number;
    total_paid_cents: number;
    pending_breakdown: {
      photographer_id: string;
      business_name: string;
      pix_key: string | null;
      pix_key_type: string | null;
      amount_cents: number;
      own_photos_cents: number;
      commission_cents: number;
      collaborator_cents: number;
      items_count: number;
    }[];
  } | null>(null);
  const [financeiroData, setFinanceiroData] = useState<FinanceiroData | null>(null);

  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const supabase = createClient();

  const buildParams = useCallback(() => {
    const params = new URLSearchParams();
    if (period === "month") {
      const now = new Date();
      params.set("from", `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`);
    } else if (period === "week") {
      const now = new Date();
      now.setDate(now.getDate() - 7);
      params.set("from", now.toISOString().split("T")[0]);
    } else if (period === "custom") {
      if (customFrom) params.set("from", customFrom);
      if (customTo) params.set("to", customTo);
    }
    return params;
  }, [period, customFrom, customTo]);

  const loadCoupons = useCallback(async () => {
    const res = await fetch("/api/admin/coupons");
    if (res.ok) {
      const json = await res.json();
      setCouponsData(json.coupons || []);
    }
  }, []);

  const loadTabData = useCallback(async (tab: Tab) => {
    setLoading(true);
    if (tab === "coupons") {
      await loadCoupons();
    } else if (tab === "payouts") {
      const res = await fetch("/api/admin/payouts");
      if (res.ok) {
        const json = await res.json();
        setPayoutsData(json);
      }
    } else if (tab === "financeiro") {
      const res = await fetch("/api/admin/costs");
      if (res.ok) setFinanceiroData(await res.json());
    } else {
      const params = buildParams();
      params.set("section", tab);
      const res = await fetch(`/api/admin/stats?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        switch (tab) {
          case "overview": setOverviewData(json); break;
          case "sales": setSalesData(json); break;
          case "growth": setGrowthData(json); break;
          case "traffic": setTrafficData(json); break;
        }
      }
    }
    setLoading(false);
  }, [buildParams, loadCoupons]);

  useEffect(() => {
    async function init() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.push("/login"); return; }
      const { data } = await supabase.from("profiles").select("role").eq("id", user.id).single();
      if (!data || data.role !== "admin") { router.push("/"); return; }
      setAuthorized(true);
    }
    init();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (authorized) loadTabData(activeTab);
  }, [authorized, activeTab, loadTabData]);

  if (!authorized) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 text-primary animate-spin" />
      </div>
    );
  }

  const TABS: { key: Tab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: "overview", label: "Visao Geral", icon: BarChart3 },
    { key: "sales", label: "Vendas por Evento", icon: ShoppingBag },
    { key: "growth", label: "Crescimento", icon: UserPlus },
    { key: "traffic", label: "Trafego", icon: Globe },
    { key: "coupons", label: "Cupons", icon: Tag },
    { key: "payouts", label: "Repasses", icon: Wallet },
    { key: "financeiro", label: "Financeiro", icon: Receipt },
  ];

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b border-border bg-surface">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-6 h-6 text-primary" />
            <h1 className="text-lg font-bold">Admin Dashboard</h1>
          </div>
          <div className="flex items-center gap-4">
            <button onClick={() => router.push("/")} className="flex items-center gap-2 text-sm text-muted hover:text-white transition-colors">
              <Home className="w-4 h-4" /> Home
            </button>
            <button onClick={() => router.push("/dashboard")} className="flex items-center gap-2 text-sm text-muted hover:text-white transition-colors">
              <LayoutDashboard className="w-4 h-4" /> Dashboard
            </button>
            <button onClick={async () => { await supabase.auth.signOut(); router.push("/"); }} className="flex items-center gap-2 text-sm text-muted hover:text-red-400 transition-colors">
              <LogOut className="w-4 h-4" /> Sair
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8">
        {/* Tabs */}
        <div className="flex flex-wrap items-center gap-1 mb-6 border-b border-border pb-0">
          {TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`flex items-center gap-2 px-4 py-3 text-sm font-medium transition-colors border-b-2 -mb-[1px] ${
                activeTab === key
                  ? "border-primary text-primary"
                  : "border-transparent text-muted hover:text-white"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>

        {/* Period filter */}
        <div className="flex flex-wrap items-center gap-2 mb-8">
          {([
            ["all", "Todo periodo"],
            ["month", "Este mes"],
            ["week", "Ultimos 7 dias"],
            ["custom", "Personalizado"],
          ] as [Period, string][]).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setPeriod(key)}
              className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                period === key ? "bg-primary text-white" : "glass hover:bg-white/10 text-muted"
              }`}
            >
              {label}
            </button>
          ))}
          {period === "custom" && (
            <div className="flex items-center gap-2 ml-2">
              <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)}
                className="bg-white/5 border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary [color-scheme:dark]" />
              <span className="text-muted text-sm">ate</span>
              <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)}
                className="bg-white/5 border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-primary [color-scheme:dark]" />
            </div>
          )}
        </div>

        {/* Tab content */}
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="w-8 h-8 text-primary animate-spin" />
          </div>
        ) : (
          <>
            {activeTab === "overview" && overviewData && <OverviewTab data={overviewData} />}
            {activeTab === "sales" && salesData && <SalesTab data={salesData} />}
            {activeTab === "growth" && growthData && <GrowthTab data={growthData} />}
            {activeTab === "traffic" && trafficData && <TrafficTab data={trafficData} />}
            {activeTab === "coupons" && <CouponsTab coupons={couponsData} onRefresh={loadCoupons} />}
            {activeTab === "payouts" && payoutsData && <PayoutsTab data={payoutsData} onRefresh={async () => { const res = await fetch("/api/admin/payouts"); if (res.ok) setPayoutsData(await res.json()); }} />}
            {activeTab === "financeiro" && financeiroData && <FinanceiroTab data={financeiroData} onRefresh={async () => { const res = await fetch("/api/admin/costs"); if (res.ok) setFinanceiroData(await res.json()); }} />}
          </>
        )}
      </main>
    </div>
  );
}

// ─── Download Order Button ───────────────────────────────────

function DownloadOrderButton({ orderId, photoCount }: { orderId: string; photoCount: number }) {
  const [loading, setLoading] = useState(false);

  async function handleDownload() {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/order-photos?order_id=${orderId}`);
      if (!res.ok) return;
      const { photos } = await res.json();

      for (const photo of photos) {
        const apiRes = await fetch(`/api/download?photo_id=${photo.photo_id}`);
        if (!apiRes.ok) continue;
        const { url, filename } = await apiRes.json();

        const fileRes = await fetch(url);
        if (!fileRes.ok) continue;
        const blob = await fileRes.blob();
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = blobUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(blobUrl);
        // Small delay between downloads to avoid browser blocking
        if (photos.length > 1) await new Promise((r) => setTimeout(r, 500));
      }
    } catch {
      // silent fail
    }
    setLoading(false);
  }

  return (
    <button
      onClick={handleDownload}
      disabled={loading}
      className="inline-flex items-center gap-1 text-xs text-primary hover:text-green-400 transition-colors disabled:opacity-50"
      title={`Baixar ${photoCount} foto${photoCount > 1 ? "s" : ""} originais`}
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
      {photoCount > 1 ? `${photoCount}` : ""}
    </button>
  );
}

// ─── Overview Tab ───────────────────────────────────────────

function OverviewTab({ data }: { data: OverviewStats }) {
  const t = data.totals;
  return (
    <>
      {/* Financial cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
        <StatCard icon={DollarSign} label="Total vendas" value={formatPrice(t.revenue_cents)} accent="text-green-400" />
        <StatCard icon={TrendingUp} label="Comissao (7%)" value={formatPrice(t.platform_fee_cents)} accent="text-primary" />
        <StatCard icon={Camera} label="Repasse (93%)" value={formatPrice(t.photographer_payout_cents)} accent="text-blue-400" />
        <StatCard icon={ShoppingBag} label="Pedidos pagos" value={String(t.orders_count)} accent="text-yellow-400" />
        <StatCard icon={TrendingUp} label="Ticket medio" value={formatPrice(t.avg_ticket_cents)} accent="text-purple-400" />
      </div>

      {/* General counts */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 mb-8">
        <div className="glass rounded-xl p-4 flex items-center gap-3">
          <CalendarDays className="w-5 h-5 text-muted" />
          <div>
            <p className="text-xs text-muted">Eventos</p>
            <p className="text-lg font-bold">{t.events_count}</p>
          </div>
        </div>
        <div className="glass rounded-xl p-4 flex items-center gap-3">
          <ImageIcon className="w-5 h-5 text-muted" />
          <div>
            <p className="text-xs text-muted">Fotos</p>
            <p className="text-lg font-bold">{t.photos_count.toLocaleString("pt-BR")}</p>
          </div>
        </div>
        <div className="glass rounded-xl p-4 flex items-center gap-3">
          <Users className="w-5 h-5 text-muted" />
          <div>
            <p className="text-xs text-muted">Total usuarios</p>
            <p className="text-lg font-bold">{t.users_count}</p>
          </div>
        </div>
        <div className="glass rounded-xl p-4 flex items-center gap-3">
          <Camera className="w-5 h-5 text-primary" />
          <div>
            <p className="text-xs text-muted">Fotografos</p>
            <p className="text-lg font-bold">{t.photographers_count}</p>
          </div>
        </div>
        <div className="glass rounded-xl p-4 flex items-center gap-3">
          <Users className="w-5 h-5 text-blue-400" />
          <div>
            <p className="text-xs text-muted">Clientes</p>
            <p className="text-lg font-bold">{t.clients_count}</p>
          </div>
        </div>
      </div>

      {/* Photographer breakdown */}
      {data.photographer_breakdown.length > 0 && (
        <div className="glass rounded-2xl p-6 mb-8">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <Camera className="w-4 h-4 text-primary" /> Vendas por fotografo
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted border-b border-border">
                  <th className="pb-3 font-medium">Fotografo</th>
                  <th className="pb-3 font-medium text-right">Fotos vendidas</th>
                  <th className="pb-3 font-medium text-right">Receita total</th>
                  <th className="pb-3 font-medium text-right">Plataforma (7%)</th>
                  <th className="pb-3 font-medium text-right">Repasse (93%)</th>
                </tr>
              </thead>
              <tbody>
                {data.photographer_breakdown.map((p) => (
                  <tr key={p.id} className="border-b border-border/50 last:border-0">
                    <td className="py-3 font-medium">{p.name}</td>
                    <td className="py-3 text-right text-muted">{p.items_sold}</td>
                    <td className="py-3 text-right text-green-400">{formatPrice(p.revenue_cents)}</td>
                    <td className="py-3 text-right text-primary">{formatPrice(p.platform_fee_cents)}</td>
                    <td className="py-3 text-right text-blue-400">{formatPrice(p.payout_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Recent orders */}
      {data.recent_orders.length > 0 && (
        <div className="glass rounded-2xl p-6">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-primary" /> Pedidos recentes
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted border-b border-border">
                  <th className="pb-3 font-medium">Data</th>
                  <th className="pb-3 font-medium">Cliente</th>
                  <th className="pb-3 font-medium">Evento</th>
                  <th className="pb-3 font-medium">Fotógrafo</th>
                  <th className="pb-3 font-medium text-center">Fotos</th>
                  <th className="pb-3 font-medium text-right">Total</th>
                  <th className="pb-3 font-medium text-right">Plataforma</th>
                  <th className="pb-3 font-medium text-center">Cupom</th>
                  <th className="pb-3 font-medium text-center">Baixar</th>
                </tr>
              </thead>
              <tbody>
                {data.recent_orders.map((o) => (
                  <tr key={o.id} className="border-b border-border/50 last:border-0">
                    <td className="py-3 text-muted">{new Date(o.created_at).toLocaleDateString("pt-BR")}</td>
                    <td className="py-3">{o.client_email}</td>
                    <td className="py-3 text-muted max-w-[160px] truncate" title={o.event_name || "—"}>
                      {o.event_name ? (o.event_name.length > 25 ? o.event_name.slice(0, 25) + "…" : o.event_name) : "—"}
                    </td>
                    <td className="py-3 text-muted">{o.photographer_name}</td>
                    <td className="py-3 text-center">{o.photo_count}</td>
                    <td className="py-3 text-right text-green-400">{formatPrice(o.total_cents)}</td>
                    <td className="py-3 text-right text-primary">{formatPrice(o.platform_fee_cents)}</td>
                    <td className="py-3 text-center">
                      {o.coupon_code ? (
                        <span className="text-xs bg-primary/15 text-primary px-2 py-0.5 rounded-full" title={`-${formatPrice(o.discount_cents)}`}>
                          {o.coupon_code}
                        </span>
                      ) : (
                        <span className="text-muted text-xs">—</span>
                      )}
                    </td>
                    <td className="py-3 text-center">
                      <DownloadOrderButton orderId={o.id} photoCount={o.photo_count} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {data.totals.orders_count === 0 && (
        <div className="glass rounded-2xl p-10 text-center">
          <ShoppingBag className="w-12 h-12 text-muted/30 mx-auto mb-4" />
          <p className="text-muted">Nenhuma venda registrada neste periodo.</p>
        </div>
      )}
    </>
  );
}

// ─── Sales by Event Tab ─────────────────────────────────────

function SalesTab({ data }: { data: { event_sales: EventSale[] } }) {
  const withSales = data.event_sales.filter((e) => e.items_sold > 0);
  const withoutSales = data.event_sales.filter((e) => e.items_sold === 0);
  const maxRevenue = Math.max(...data.event_sales.map((e) => e.revenue_cents), 1);

  return (
    <>
      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard
          icon={CalendarDays}
          label="Eventos com vendas"
          value={String(withSales.length)}
          accent="text-green-400"
          sub={`de ${data.event_sales.length} total`}
        />
        <StatCard
          icon={ImageIcon}
          label="Total fotos vendidas"
          value={String(withSales.reduce((s, e) => s + e.items_sold, 0))}
          accent="text-primary"
        />
        <StatCard
          icon={DollarSign}
          label="Receita total"
          value={formatPrice(withSales.reduce((s, e) => s + e.revenue_cents, 0))}
          accent="text-green-400"
        />
        <StatCard
          icon={TrendingUp}
          label="Comissao total"
          value={formatPrice(withSales.reduce((s, e) => s + e.platform_fee_cents, 0))}
          accent="text-yellow-400"
        />
      </div>

      {/* Events with sales */}
      {withSales.length > 0 && (
        <div className="glass rounded-2xl p-6 mb-8">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-primary" /> Eventos com vendas
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted border-b border-border">
                  <th className="pb-3 font-medium">Evento</th>
                  <th className="pb-3 font-medium">Fotografo</th>
                  <th className="pb-3 font-medium text-right">Fotos</th>
                  <th className="pb-3 font-medium text-right">Vendidas</th>
                  <th className="pb-3 font-medium text-right">% vendidas</th>
                  <th className="pb-3 font-medium text-right">Pedidos</th>
                  <th className="pb-3 font-medium text-right">Preço unit.</th>
                  <th className="pb-3 font-medium text-right">Receita</th>
                  <th className="pb-3 font-medium w-32"></th>
                </tr>
              </thead>
              <tbody>
                {withSales.map((e) => {
                  const soldPct = e.photo_count > 0 ? Math.round((e.items_sold / e.photo_count) * 100) : 0;
                  return (
                  <tr key={e.id} className="border-b border-border/50 last:border-0">
                    <td className="py-3 font-medium max-w-[200px] truncate">{e.title}</td>
                    <td className="py-3 text-muted">{e.photographer}</td>
                    <td className="py-3 text-right text-muted">{e.photo_count}</td>
                    <td className="py-3 text-right text-primary">{e.items_sold}</td>
                    <td className="py-3 text-right">
                      <span className={`text-xs px-2 py-0.5 rounded-full ${soldPct >= 20 ? "bg-green-500/15 text-green-400" : soldPct >= 10 ? "bg-yellow-500/15 text-yellow-400" : "bg-red-500/15 text-red-400"}`}>
                        {soldPct}%
                      </span>
                    </td>
                    <td className="py-3 text-right text-muted">{e.orders_count}</td>
                    <td className="py-3 text-right text-muted">{formatPrice(e.price_cents)}</td>
                    <td className="py-3 text-right text-green-400 font-medium">{formatPrice(e.revenue_cents)}</td>
                    <td className="py-3 pl-3">
                      <MiniBar value={e.revenue_cents} max={maxRevenue} />
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Events without sales */}
      {withoutSales.length > 0 && (
        <div className="glass rounded-2xl p-6">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2 text-muted">
            <CalendarDays className="w-4 h-4" /> Eventos sem vendas ({withoutSales.length})
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted border-b border-border">
                  <th className="pb-3 font-medium">Evento</th>
                  <th className="pb-3 font-medium">Fotografo</th>
                  <th className="pb-3 font-medium text-right">Fotos</th>
                  <th className="pb-3 font-medium text-right">Preco</th>
                  <th className="pb-3 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {withoutSales.map((e) => (
                  <tr key={e.id} className="border-b border-border/50 last:border-0">
                    <td className="py-3 font-medium max-w-[200px] truncate text-muted">{e.title}</td>
                    <td className="py-3 text-muted">{e.photographer}</td>
                    <td className="py-3 text-right text-muted">{e.photo_count}</td>
                    <td className="py-3 text-right text-muted">{formatPrice(e.price_cents)}</td>
                    <td className="py-3 text-right">
                      <span className={`text-xs px-2 py-1 rounded-full ${
                        e.status === "active" ? "bg-green-500/15 text-green-400" :
                        e.status === "scheduled" ? "bg-yellow-500/15 text-yellow-400" :
                        "bg-white/10 text-muted"
                      }`}>
                        {e.status === "active" ? "Ativo" : e.status === "scheduled" ? "Agendado" : "Inativo"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

// ─── Growth Tab ─────────────────────────────────────────────

function GrowthTab({ data }: { data: GrowthData }) {
  const lastCum = data.cumulative_growth[data.cumulative_growth.length - 1];
  const totalNow = lastCum ? lastCum.total_clients + lastCum.total_photographers : 0;

  // Last 30 days signups
  const last30 = data.daily_growth.slice(-30);
  const newClientsLast30 = last30.reduce((s, d) => s + d.clients, 0);
  const newPhotographersLast30 = last30.reduce((s, d) => s + d.photographers, 0);

  // Last 7 days
  const last7 = data.daily_growth.slice(-7);
  const newClientsLast7 = last7.reduce((s, d) => s + d.clients, 0);
  const newPhotographersLast7 = last7.reduce((s, d) => s + d.photographers, 0);

  return (
    <>
      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard icon={Users} label="Total usuarios" value={String(totalNow)} accent="text-white" />
        <StatCard
          icon={UserPlus}
          label="Novos (7 dias)"
          value={String(newClientsLast7 + newPhotographersLast7)}
          accent="text-green-400"
          sub={`${newClientsLast7} clientes, ${newPhotographersLast7} fotografos`}
        />
        <StatCard
          icon={UserPlus}
          label="Novos (30 dias)"
          value={String(newClientsLast30 + newPhotographersLast30)}
          accent="text-blue-400"
          sub={`${newClientsLast30} clientes, ${newPhotographersLast30} fotografos`}
        />
        <StatCard
          icon={Camera}
          label="Total fotografos"
          value={String(lastCum?.total_photographers || 0)}
          accent="text-primary"
          sub={`${lastCum?.total_clients || 0} clientes`}
        />
      </div>

      {/* Hourly sales chart (last 48h) */}
      {data.hourly_sales && data.hourly_sales.length > 0 && (
        <div className="glass rounded-2xl p-6 mb-8">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-primary" /> Vendas hora a hora (últimas 48h)
          </h2>
          {(() => {
            const sales = data.hourly_sales!;
            const totalRevenue = sales.reduce((s, h) => s + h.revenue_cents, 0);
            const totalOrders = sales.reduce((s, h) => s + h.orders_count, 0);
            const totalFee = sales.reduce((s, h) => s + h.platform_fee_cents, 0);
            const maxVal = Math.max(...sales.map((h) => h.revenue_cents), 1);
            return (
              <>
                <div className="flex items-center gap-4 mb-3 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <div className="w-2.5 h-2.5 rounded-sm bg-green-400" />
                    <span className="text-xs text-muted">Receita</span>
                  </div>
                  <span className="text-xs text-muted">
                    Total: <span className="text-white font-medium">{formatPrice(totalRevenue)}</span> · {totalOrders} pedido{totalOrders !== 1 ? "s" : ""} · Comissão: <span className="text-primary font-medium">{formatPrice(totalFee)}</span>
                  </span>
                </div>
                <div className="flex items-end gap-[1px] overflow-x-auto pb-1" style={{ minHeight: 200 }}>
                  {sales.map((h, i) => {
                    const pct = Math.max((h.revenue_cents / maxVal) * 100, h.revenue_cents > 0 ? 6 : 2);
                    const isNow = i === sales.length - 1;
                    const showLabel = i % 6 === 0 || isNow;
                    return (
                      <div key={h.hour} className="flex flex-col items-center gap-0.5 flex-1 min-w-[12px]">
                        <div className="w-full flex flex-col items-center justify-end" style={{ height: 160 }}>
                          {h.orders_count > 0 && (
                            <span className="text-[9px] text-muted whitespace-nowrap leading-none mb-0.5">
                              {h.orders_count}
                            </span>
                          )}
                          <div
                            className={`w-full rounded-t transition-colors ${h.revenue_cents > 0 ? "bg-green-400" : "bg-white/5"} hover:opacity-80`}
                            style={{ height: `${pct}%` }}
                            title={`${h.hour}\n${formatPrice(h.revenue_cents)} · ${h.orders_count} pedido(s)`}
                          />
                        </div>
                        {showLabel ? (
                          <span className={`text-[7px] whitespace-nowrap ${isNow ? "text-primary font-semibold" : "text-muted"}`}>
                            {h.hour}
                          </span>
                        ) : (
                          <span className="text-[7px] invisible">.</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* Monthly revenue chart */}
      {data.monthly_revenue && data.monthly_revenue.length > 0 && (
        <div className="glass rounded-2xl p-6 mb-8">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-primary" /> Receita e comissão por mês (últimos 6 meses)
          </h2>
          {(() => {
            const MONTHS = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];
            const maxVal = Math.max(...data.monthly_revenue!.flatMap((x) => [x.revenue_cents, x.platform_fee_cents]), 1);
            return (
              <>
                <div className="flex items-center gap-4 mb-3">
                  <div className="flex items-center gap-1.5">
                    <div className="w-2.5 h-2.5 rounded-sm bg-green-400" />
                    <span className="text-xs text-muted">Receita total</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-2.5 h-2.5 rounded-sm bg-primary" />
                    <span className="text-xs text-muted">Comissão plataforma (7%)</span>
                  </div>
                </div>
                <div className="flex items-end justify-evenly" style={{ minHeight: 200 }}>
                  {data.monthly_revenue!.map((m) => {
                    const revPct = Math.max((m.revenue_cents / maxVal) * 100, m.revenue_cents > 0 ? 6 : 2);
                    const feePct = Math.max((m.platform_fee_cents / maxVal) * 100, m.platform_fee_cents > 0 ? 6 : 2);
                    const mo = parseInt(m.month.slice(5, 7), 10);
                    return (
                      <div key={m.month} className="flex flex-col items-center gap-1 flex-1 max-w-[120px]">
                        <div className="flex items-end gap-2 w-full" style={{ height: 160 }}>
                          <div className="flex-1 flex flex-col items-center justify-end h-full">
                            {m.revenue_cents > 0 && (
                              <span className="text-[11px] text-muted mb-0.5">R${(m.revenue_cents / 100).toFixed(0)}</span>
                            )}
                            <div
                              className="w-full rounded-t bg-green-400 hover:opacity-80 transition-opacity"
                              style={{ height: `${revPct}%` }}
                              title={`Receita: R$${(m.revenue_cents / 100).toFixed(2)}`}
                            />
                          </div>
                          <div className="flex-1 flex flex-col items-center justify-end h-full">
                            {m.platform_fee_cents > 0 && (
                              <span className="text-[11px] text-muted mb-0.5">R${(m.platform_fee_cents / 100).toFixed(0)}</span>
                            )}
                            <div
                              className="w-full rounded-t bg-primary hover:opacity-80 transition-opacity"
                              style={{ height: `${feePct}%` }}
                              title={`Comissão: R$${(m.platform_fee_cents / 100).toFixed(2)}`}
                            />
                          </div>
                        </div>
                        <span className="text-xs text-muted font-medium">{MONTHS[mo - 1]}</span>
                      </div>
                    );
                  })}
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* Daily new signups chart */}
      <div className="glass rounded-2xl p-6 mb-8">
        <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-primary" /> Novos cadastros por dia (últimos 60 dias)
        </h2>
        <BarChart
          data={data.daily_growth}
          bars={[
            { key: "clients", color: "bg-blue-400", label: "Clientes" },
            { key: "photographers", color: "bg-primary", label: "Fotógrafos" },
          ]}
          labelKey="date"
          height={180}
          showValues
        />
      </div>

      {/* Cumulative growth chart */}
      <div className="glass rounded-2xl p-6">
        <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-primary" /> Crescimento acumulado (últimos 60 dias)
        </h2>
        <BarChart
          data={data.cumulative_growth}
          bars={[
            { key: "total_clients", color: "bg-blue-400", label: "Clientes" },
            { key: "total_photographers", color: "bg-primary", label: "Fotógrafos" },
          ]}
          labelKey="date"
          height={180}
          showValues
          aggregateMode="last"
        />
      </div>
    </>
  );
}

// ─── Traffic Tab ────────────────────────────────────────────

function TrafficTab({ data }: { data: TrafficData }) {
  const totalDevices = data.devices.reduce((s, d) => s + d.count, 0);
  const [showAllUa, setShowAllUa] = useState(false);
  const visibleUa = showAllUa ? data.user_agents : data.user_agents.slice(0, 20);

  return (
    <>
      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard icon={Eye} label="Page views" value={data.totals.views.toLocaleString("pt-BR")} accent="text-blue-400" sub={data.totals.bot_views ? `+${data.totals.bot_views.toLocaleString("pt-BR")} bots filtrados` : undefined} />
        <StatCard icon={Users} label="Sessoes unicas" value={data.totals.sessions.toLocaleString("pt-BR")} accent="text-primary" />
        <StatCard
          icon={ScanFace}
          label="Buscas faciais"
          value={(data.totals.face_searches || 0).toLocaleString("pt-BR")}
          accent="text-yellow-400"
        />
        <StatCard
          icon={Smartphone}
          label="Mobile"
          value={`${totalDevices > 0 ? Math.round(((data.devices.find((d) => d.name === "Mobile")?.count || 0) / totalDevices) * 100) : 0}%`}
          accent="text-purple-400"
          sub={`Desktop: ${totalDevices > 0 ? Math.round(((data.devices.find((d) => d.name === "Desktop")?.count || 0) / totalDevices) * 100) : 0}%`}
        />
      </div>

      {data.totals.views === 0 ? (
        <div className="glass rounded-2xl p-10 text-center">
          <Globe className="w-12 h-12 text-muted/30 mx-auto mb-4" />
          <p className="text-muted">Nenhum dado de trafego ainda.</p>
          <p className="text-muted text-xs mt-2">Os dados comecarao a aparecer conforme visitantes acessam o site.</p>
        </div>
      ) : (
        <>
          {/* Daily views chart */}
          <div className="glass rounded-2xl p-6 mb-8">
            <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
              <Eye className="w-4 h-4 text-primary" /> Visualizacoes por dia
            </h2>
            <BarChart
              data={data.daily_views}
              bars={[
                { key: "views", color: "bg-blue-400", label: "Page views" },
                { key: "sessions", color: "bg-primary", label: "Sessoes" },
              ]}
              labelKey="date"
              height={180}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-8">
            {/* Top pages */}
            <div className="glass rounded-2xl p-6">
              <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
                <ArrowUpRight className="w-4 h-4 text-primary" /> Paginas mais visitadas
              </h2>
              <div className="space-y-2">
                {data.top_pages.map((p) => {
                  const maxCount = data.top_pages[0]?.count || 1;
                  return (
                    <div key={p.path} className="flex items-center gap-3">
                      <span className="text-xs text-muted font-mono truncate flex-1 min-w-0">{p.path}</span>
                      <span className="text-xs text-white font-medium w-10 text-right">{p.count}</span>
                      <div className="w-20">
                        <MiniBar value={p.count} max={maxCount} color="bg-blue-400" />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Browsers & Devices */}
            <div className="space-y-8">
              <div className="glass rounded-2xl p-6">
                <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
                  <Monitor className="w-4 h-4 text-primary" /> Navegadores
                </h2>
                <div className="space-y-2">
                  {data.browsers.map((b) => {
                    const maxViews = data.browsers[0]?.views || 1;
                    return (
                      <div key={b.name} className="flex items-center gap-3">
                        <span className="text-sm w-20">{b.name}</span>
                        <div className="flex-1">
                          <MiniBar value={b.views} max={maxViews} color="bg-primary" />
                        </div>
                        <span className="text-xs text-muted w-16 text-right">{b.sessions} sess.</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Devices */}
              <div className="glass rounded-2xl p-6">
                <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-primary" /> Dispositivos
                </h2>
                <div className="flex gap-4">
                  {data.devices.map((d) => {
                    const pct = totalDevices > 0 ? Math.round((d.count / totalDevices) * 100) : 0;
                    return (
                      <div key={d.name} className="flex-1 text-center">
                        <p className="text-2xl font-bold text-primary">{pct}%</p>
                        <p className="text-xs text-muted mt-1">{d.name}</p>
                        <p className="text-xs text-muted">{d.count} views</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Referrers */}
          {data.referrers.length > 0 && (
            <div className="glass rounded-2xl p-6 mb-8">
              <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
                <ExternalLink className="w-4 h-4 text-primary" /> Fontes de trafego
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {data.referrers.map((r) => (
                  <div key={r.source} className="bg-white/5 rounded-xl p-3 text-center">
                    <p className="text-sm font-medium truncate">{r.source}</p>
                    <p className="text-lg font-bold text-primary mt-1">{r.count}</p>
                    <p className="text-xs text-muted">visitas</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Event Conversion */}
          {data.event_conversion.length > 0 && (
            <div className="glass rounded-2xl p-6 mb-8">
              <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
                <MousePointerClick className="w-4 h-4 text-primary" /> Conversao por evento (visitas vs compras)
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-muted border-b border-border">
                      <th className="pb-3 font-medium">Evento</th>
                      <th className="pb-3 font-medium text-right">Views</th>
                      <th className="pb-3 font-medium text-right">Visitantes</th>
                      <th className="pb-3 font-medium text-right">Compras</th>
                      <th className="pb-3 font-medium text-right">Conversao</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.event_conversion.map((e) => (
                      <tr key={e.event_id} className="border-b border-border/50 last:border-0">
                        <td className="py-3 font-medium max-w-[250px] truncate">{e.title}</td>
                        <td className="py-3 text-right text-muted">{e.views}</td>
                        <td className="py-3 text-right text-blue-400">{e.visitors}</td>
                        <td className="py-3 text-right text-green-400">{e.orders}</td>
                        <td className="py-3 text-right">
                          <span className={`font-medium ${e.conversion_rate > 0 ? "text-primary" : "text-muted"}`}>
                            {e.conversion_rate}%
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Face searches by event */}
          {data.face_searches && data.face_searches.length > 0 && (
            <div className="glass rounded-2xl p-6 mb-8">
              <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
                <ScanFace className="w-4 h-4 text-primary" /> Buscas faciais por evento
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-muted border-b border-border">
                      <th className="pb-3 font-medium">Evento</th>
                      <th className="pb-3 font-medium text-right">Buscas</th>
                      <th className="pb-3 font-medium text-right">Usuarios</th>
                      <th className="pb-3 font-medium text-right">Media resultados</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.face_searches.map((s) => (
                      <tr key={s.event_id} className="border-b border-border/50 last:border-0">
                        <td className="py-3 font-medium max-w-[250px] truncate">{s.title}</td>
                        <td className="py-3 text-right text-blue-400">{s.searches}</td>
                        <td className="py-3 text-right text-primary">{s.unique_users}</td>
                        <td className="py-3 text-right">
                          <span className={s.avg_results > 0 ? "text-green-400" : "text-muted"}>
                            {s.avg_results}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* User Agent / Session table */}
          {data.user_agents.length > 0 && (
            <div className="glass rounded-2xl p-6">
              <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
                <Monitor className="w-4 h-4 text-primary" /> Sessoes por User Agent
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-muted border-b border-border">
                      <th className="pb-3 font-medium">Navegador</th>
                      <th className="pb-3 font-medium">SO</th>
                      <th className="pb-3 font-medium">Dispositivo</th>
                      <th className="pb-3 font-medium text-right">Sessoes</th>
                      <th className="pb-3 font-medium text-right">Views</th>
                      <th className="pb-3 font-medium">Ultimo acesso</th>
                      <th className="pb-3 font-medium">User Agent</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleUa.map((ua, i) => (
                      <tr key={i} className="border-b border-border/50 last:border-0">
                        <td className="py-3 font-medium">{ua.browser}</td>
                        <td className="py-3 text-muted">{ua.os}</td>
                        <td className="py-3">
                          <span className={`text-xs px-2 py-1 rounded-full ${
                            ua.device === "Mobile" ? "bg-purple-500/15 text-purple-400" :
                            ua.device === "Tablet" ? "bg-yellow-500/15 text-yellow-400" :
                            "bg-white/10 text-muted"
                          }`}>
                            {ua.device}
                          </span>
                        </td>
                        <td className="py-3 text-right text-primary font-medium">{ua.sessions}</td>
                        <td className="py-3 text-right text-muted">{ua.views}</td>
                        <td className="py-3 text-muted text-xs">{formatDateFull(ua.last_seen)}</td>
                        <td className="py-3 text-muted text-[10px] font-mono max-w-[200px] truncate">{ua.raw}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.user_agents.length > 20 && (
                <button
                  onClick={() => setShowAllUa(!showAllUa)}
                  className="mt-3 text-xs text-primary hover:underline"
                >
                  {showAllUa ? "Mostrar menos" : `Mostrar todos (${data.user_agents.length})`}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}

// ─── Coupons Tab ────────────────────────────────────────────

function CouponsTab({ coupons, onRefresh }: { coupons: Coupon[]; onRefresh: () => Promise<void> }) {
  const [showForm, setShowForm] = useState(false);
  const [formLoading, setFormLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState<"percentage" | "fixed">("percentage");
  const [discountValue, setDiscountValue] = useState("");
  const [minOrder, setMinOrder] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [maxPhotos, setMaxPhotos] = useState("");
  const [expiresAt, setExpiresAt] = useState("");

  async function handleCreate() {
    if (!code.trim() || !discountValue) return;
    setFormLoading(true);
    setFormError(null);

    const res = await fetch("/api/admin/coupons", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: code.trim(),
        discount_type: discountType,
        discount_value: discountType === "fixed"
          ? Math.round(parseFloat(discountValue) * 100)
          : parseInt(discountValue),
        min_order_cents: minOrder ? Math.round(parseFloat(minOrder) * 100) : null,
        max_uses: maxUses ? parseInt(maxUses) : null,
        max_photos: maxPhotos ? parseInt(maxPhotos) : null,
        expires_at: expiresAt || null,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      setFormError(data.error);
    } else {
      setShowForm(false);
      setCode("");
      setDiscountValue("");
      setMinOrder("");
      setMaxUses("");
      setMaxPhotos("");
      setExpiresAt("");
      await onRefresh();
    }
    setFormLoading(false);
  }

  async function handleToggle(coupon: Coupon) {
    await fetch("/api/admin/coupons", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: coupon.id, active: !coupon.active }),
    });
    await onRefresh();
  }

  async function handleDelete(id: string) {
    if (!confirm("Tem certeza que deseja excluir este cupom?")) return;
    await fetch(`/api/admin/coupons?id=${id}`, { method: "DELETE" });
    await onRefresh();
  }

  const activeCoupons = coupons.filter((c) => c.active);
  const inactiveCoupons = coupons.filter((c) => !c.active);
  const totalUsed = coupons.reduce((s, c) => s + c.used_count, 0);

  return (
    <>
      {/* Summary + create button */}
      <div className="flex items-center justify-between mb-8">
        <div className="flex gap-4">
          <StatCard icon={Tag} label="Cupons ativos" value={String(activeCoupons.length)} accent="text-primary" />
          <StatCard icon={Check} label="Total utilizados" value={String(totalUsed)} accent="text-green-400" />
        </div>
        <button
          onClick={() => setShowForm(!showForm)}
          className="flex items-center gap-2 bg-primary hover:bg-primary-dark text-white px-4 py-2.5 rounded-xl text-sm font-medium transition-colors"
        >
          <Plus className="w-4 h-4" />
          Novo cupom
        </button>
      </div>

      {/* Create form */}
      {showForm && (
        <div className="glass rounded-2xl p-6 mb-8">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <Plus className="w-4 h-4 text-primary" /> Criar novo cupom
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="text-xs text-muted block mb-1">Codigo do cupom</label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="Ex: BEMVINDO10"
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs text-muted block mb-1">Tipo de desconto</label>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as "percentage" | "fixed")}
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary [color-scheme:dark]"
              >
                <option value="percentage">Percentual (%)</option>
                <option value="fixed">Valor fixo (R$)</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-muted block mb-1">
                {discountType === "percentage" ? "Percentual (%)" : "Valor (R$)"}
              </label>
              <input
                type="number"
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                placeholder={discountType === "percentage" ? "10" : "5.00"}
                min="1"
                max={discountType === "percentage" ? "100" : undefined}
                step={discountType === "fixed" ? "0.01" : "1"}
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs text-muted block mb-1">Pedido minimo (R$, opcional)</label>
              <input
                type="number"
                value={minOrder}
                onChange={(e) => setMinOrder(e.target.value)}
                placeholder="0.00"
                step="0.01"
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs text-muted block mb-1">Usos maximos (opcional)</label>
              <input
                type="number"
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="Ilimitado"
                min="1"
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs text-muted block mb-1">Limite de fotos (opcional)</label>
              <input
                type="number"
                value={maxPhotos}
                onChange={(e) => setMaxPhotos(e.target.value)}
                placeholder="Ilimitado"
                min="1"
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs text-muted block mb-1">Validade (opcional)</label>
              <input
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary [color-scheme:dark]"
              />
            </div>
          </div>

          {formError && (
            <p className="text-sm text-red-400 mt-3">{formError}</p>
          )}

          <div className="flex gap-3 mt-5">
            <button
              onClick={handleCreate}
              disabled={formLoading || !code.trim() || !discountValue}
              className="flex items-center gap-2 bg-primary hover:bg-primary-dark text-white px-5 py-2.5 rounded-xl text-sm font-medium transition-colors disabled:opacity-50"
            >
              {formLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Criar cupom
            </button>
            <button
              onClick={() => { setShowForm(false); setFormError(null); }}
              className="px-5 py-2.5 text-sm text-muted hover:text-white transition-colors"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Coupons table */}
      {coupons.length === 0 ? (
        <div className="glass rounded-2xl p-10 text-center">
          <Tag className="w-12 h-12 text-muted/30 mx-auto mb-4" />
          <p className="text-muted">Nenhum cupom criado ainda.</p>
        </div>
      ) : (
        <div className="glass rounded-2xl p-6">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <Tag className="w-4 h-4 text-primary" /> Todos os cupons
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted border-b border-border">
                  <th className="pb-3 pr-4 font-medium">Código</th>
                  <th className="pb-3 pr-4 font-medium">Desconto</th>
                  <th className="pb-3 pr-4 font-medium text-right whitespace-nowrap">Pedido mín.</th>
                  <th className="pb-3 pr-4 font-medium text-right">Usos</th>
                  <th className="pb-3 pr-4 font-medium text-right whitespace-nowrap">Máx fotos</th>
                  <th className="pb-3 pr-4 font-medium whitespace-nowrap">Validade</th>
                  <th className="pb-3 pr-4 font-medium text-center">Status</th>
                  <th className="pb-3 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody>
                {coupons.map((c) => {
                  const isExpired = c.expires_at && new Date(c.expires_at) < new Date();
                  const isMaxed = (c.max_uses !== null && c.used_count >= c.max_uses)
                    || (c.max_photos !== null && (c.used_photos || 0) >= c.max_photos);
                  return (
                    <tr key={c.id} className="border-b border-border/50 last:border-0">
                      <td className="py-3 pr-4 font-mono font-bold text-primary whitespace-nowrap">{c.code}</td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        {c.discount_type === "percentage"
                          ? `${c.discount_value}%`
                          : formatPrice(c.discount_value)}
                      </td>
                      <td className="py-3 pr-4 text-right text-muted whitespace-nowrap">
                        {c.min_order_cents ? formatPrice(c.min_order_cents) : "—"}
                      </td>
                      <td className="py-3 pr-4 text-right whitespace-nowrap">
                        <span className="text-white">{c.used_count}</span>
                        <span className="text-muted">/{c.max_uses ?? "∞"}</span>
                      </td>
                      <td className="py-3 pr-4 text-right whitespace-nowrap">
                        {c.max_photos ? (
                          <>
                            <span className="text-white">{c.used_photos || 0}</span>
                            <span className="text-muted">/{c.max_photos}</span>
                          </>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-muted whitespace-nowrap">
                        {c.expires_at
                          ? new Date(c.expires_at).toLocaleDateString("pt-BR")
                          : "Sem validade"}
                        {isExpired && <span className="text-red-400 text-xs ml-1">(expirado)</span>}
                      </td>
                      <td className="py-3 pr-4 text-center">
                        <span className={`text-xs px-2 py-1 rounded-full ${
                          !c.active ? "bg-white/10 text-muted" :
                          isExpired || isMaxed ? "bg-yellow-500/15 text-yellow-400" :
                          "bg-green-500/15 text-green-400"
                        }`}>
                          {!c.active ? "Inativo" : isExpired ? "Expirado" : isMaxed ? "Esgotado" : "Ativo"}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => handleToggle(c)}
                            className={`p-1.5 rounded-lg transition-colors ${
                              c.active ? "text-yellow-400 hover:bg-yellow-400/10" : "text-green-400 hover:bg-green-400/10"
                            }`}
                            title={c.active ? "Desativar" : "Ativar"}
                          >
                            <Power className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDelete(c.id)}
                            className="p-1.5 rounded-lg text-red-400 hover:bg-red-400/10 transition-colors"
                            title="Excluir"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Recovery emails */}
      <RecoverySection />
    </>
  );
}

// ─── Recovery Section ────────────────────────────────────

interface RecoveryCandidate {
  client_id: string;
  email: string;
  first_name: string;
  event_id: string;
  event_name: string;
  event_date: string;
}

function RecoverySection() {
  const [campaign, setCampaign] = useState("VOLTA50-1226");
  const [couponCode, setCouponCode] = useState("VOLTA50");
  const [testEmail, setTestEmail] = useState("");
  const [candidates, setCandidates] = useState<RecoveryCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ sent: number; failed: number } | null>(null);
  const [expanded, setExpanded] = useState(false);

  async function handlePreview() {
    setLoading(true);
    setResult(null);
    const params = new URLSearchParams({ campaign });
    if (testEmail.trim()) params.set("test_email", testEmail.trim());
    const res = await fetch(`/api/admin/recovery-email?${params}`);
    const data = await res.json();
    setCandidates(data.candidates || []);
    setLoading(false);
  }

  async function handleSend() {
    if (candidates.length === 0) return;
    const target = testEmail.trim() ? `para ${testEmail.trim()}` : `para ${candidates.length} clientes`;
    if (!confirm(`Enviar ${candidates.length} email(s) de recuperação ${target}?`)) return;
    setSending(true);
    setResult(null);
    const res = await fetch("/api/admin/recovery-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        campaign,
        coupon_code: couponCode,
        test_email: testEmail.trim() || undefined,
      }),
    });
    const data = await res.json();
    setResult({ sent: data.sent || 0, failed: data.failed || 0 });
    setCandidates([]);
    setSending(false);
  }

  return (
    <div className="glass rounded-2xl p-6 mb-8">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between"
      >
        <h2 className="text-sm font-semibold flex items-center gap-2">
          <Mail className="w-4 h-4 text-yellow-400" /> Recuperação de clientes
        </h2>
        <span className="text-muted text-xs">{expanded ? "Fechar" : "Expandir"}</span>
      </button>

      {expanded && (
        <div className="mt-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
            <div>
              <label className="text-xs text-muted block mb-1">Campanha</label>
              <input
                type="text"
                value={campaign}
                onChange={(e) => setCampaign(e.target.value)}
                placeholder="VOLTA50-1226"
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs text-muted block mb-1">Código do cupom</label>
              <input
                type="text"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                placeholder="VOLTA50"
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs text-muted block mb-1">Email de teste (opcional)</label>
              <input
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="Vazio = todos os candidatos"
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="flex gap-3 mb-4">
            <button
              onClick={handlePreview}
              disabled={loading || !campaign}
              className="flex items-center gap-2 bg-white/10 hover:bg-white/15 text-white px-4 py-2.5 rounded-xl text-sm font-medium transition-colors disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
              Preview
            </button>
            <button
              onClick={handleSend}
              disabled={sending || candidates.length === 0}
              className="flex items-center gap-2 bg-yellow-500 hover:bg-yellow-600 text-black px-4 py-2.5 rounded-xl text-sm font-medium transition-colors disabled:opacity-50"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Enviar {candidates.length > 0 ? `(${candidates.length})` : ""}
            </button>
          </div>

          {result && (
            <div className={`text-sm mb-4 px-4 py-3 rounded-xl ${result.failed > 0 ? "bg-red-500/10 text-red-400" : "bg-green-500/10 text-green-400"}`}>
              {result.sent} enviado(s){result.failed > 0 ? `, ${result.failed} falha(s)` : ""} — registrados em recovery_emails
            </div>
          )}

          {candidates.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted border-b border-border">
                    <th className="pb-3 pr-4 font-medium">Email</th>
                    <th className="pb-3 pr-4 font-medium">Nome</th>
                    <th className="pb-3 pr-4 font-medium">Evento</th>
                    <th className="pb-3 font-medium">Data do evento</th>
                  </tr>
                </thead>
                <tbody>
                  {candidates.map((c, i) => (
                    <tr key={`${c.client_id}-${c.event_id}-${i}`} className="border-b border-border/50 last:border-0">
                      <td className="py-2 pr-4 text-muted">{c.email}</td>
                      <td className="py-2 pr-4">{c.first_name}</td>
                      <td className="py-2 pr-4 text-primary">{c.event_name}</td>
                      <td className="py-2 text-muted">
                        {c.event_date ? new Date(c.event_date).toLocaleDateString("pt-BR") : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Payouts Tab ─────────────────────────────────────────────

function PayoutsTab({ data, onRefresh }: { data: { batches: any[]; total_pending_cents: number; total_paid_cents: number; pending_breakdown: { photographer_id: string; business_name: string; pix_key: string | null; pix_key_type: string | null; amount_cents: number; own_photos_cents: number; commission_cents: number; collaborator_cents: number; items_count: number }[] }; onRefresh: () => void }) {
  const [generating, setGenerating] = useState(false);
  const [fixingOrphans, setFixingOrphans] = useState(false);
  const [markingPaid, setMarkingPaid] = useState<string | null>(null);

  async function handleGenerateBatches() {
    if (!confirm("Gerar lotes de repasse para payouts pendentes >= R$10,00?")) return;
    setGenerating(true);
    const res = await fetch("/api/admin/payouts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "generate_batches" }),
    });
    if (res.ok) {
      const json = await res.json();
      alert(`${json.batches_created} lote(s) criado(s).`);
      onRefresh();
    }
    setGenerating(false);
  }

  async function handleFixOrphans() {
    if (!confirm("Corrigir payouts pendentes que nao foram vinculados aos lotes pagos?")) return;
    setFixingOrphans(true);
    const res = await fetch("/api/admin/payouts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "fix_orphans" }),
    });
    if (res.ok) {
      const json = await res.json();
      alert(`${json.fixed} payout(s) corrigido(s).`);
      onRefresh();
    }
    setFixingOrphans(false);
  }

  async function handleMarkPaid(batchId: string) {
    if (!confirm("Marcar este lote como pago? Confirme que a transferencia Pix foi realizada.")) return;
    setMarkingPaid(batchId);
    await fetch("/api/admin/payouts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_paid", batch_id: batchId }),
    });
    onRefresh();
    setMarkingPaid(null);
  }

  const pixTypeLabels: Record<string, string> = {
    cpf: "CPF", cnpj: "CNPJ", email: "E-mail", phone: "Telefone", random: "Aleatoria",
  };

  return (
    <>
      {/* Summary cards */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        <StatCard icon={Wallet} label="Total pendente" value={formatPrice(data.total_pending_cents)} accent="text-yellow-400" />
        <StatCard icon={Check} label="Total pago" value={formatPrice(data.total_paid_cents)} accent="text-primary" />
        <div className="glass rounded-2xl p-5 flex items-center justify-center gap-3">
          <button
            onClick={handleGenerateBatches}
            disabled={generating}
            className="bg-primary hover:bg-primary-dark text-white px-6 py-3 rounded-xl text-sm font-medium transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Gerar lotes
          </button>
          {data.pending_breakdown.length > 0 && (
            <button
              onClick={handleFixOrphans}
              disabled={fixingOrphans}
              className="bg-yellow-500/15 hover:bg-yellow-500/25 text-yellow-400 px-4 py-3 rounded-xl text-xs font-medium transition-colors disabled:opacity-50 flex items-center gap-2"
            >
              {fixingOrphans ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
              Corrigir pendentes
            </button>
          )}
        </div>
      </div>

      {/* Pending breakdown by photographer */}
      {data.pending_breakdown.length > 0 && (
        <div className="glass rounded-2xl p-6 mb-6">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <Camera className="w-4 h-4 text-yellow-400" /> Pendente por fotografo
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted border-b border-border">
                  <th className="pb-3 font-medium">Fotografo</th>
                  <th className="pb-3 font-medium text-center">Itens</th>
                  <th className="pb-3 font-medium text-right">Fotos proprias</th>
                  <th className="pb-3 font-medium text-right">Comissao</th>
                  <th className="pb-3 font-medium text-right">Colaborador</th>
                  <th className="pb-3 font-medium text-right pr-6">Total</th>
                  <th className="pb-3 font-medium pl-6">Chave Pix</th>
                </tr>
              </thead>
              <tbody>
                {data.pending_breakdown.map((p) => (
                  <tr key={p.photographer_id} className="border-b border-border/50 last:border-0">
                    <td className="py-3 font-medium">{p.business_name}</td>
                    <td className="py-3 text-center text-muted">{p.items_count}</td>
                    <td className="py-3 text-right text-muted">{p.own_photos_cents > 0 ? formatPrice(p.own_photos_cents) : "—"}</td>
                    <td className="py-3 text-right text-muted">{p.commission_cents > 0 ? formatPrice(p.commission_cents) : "—"}</td>
                    <td className="py-3 text-right text-muted">{p.collaborator_cents > 0 ? formatPrice(p.collaborator_cents) : "—"}</td>
                    <td className="py-3 text-right pr-6 font-semibold text-yellow-400">{formatPrice(p.amount_cents)}</td>
                    <td className="py-3 pl-6">
                      {p.pix_key ? (
                        <>
                          <span className="text-xs">{p.pix_key}</span>
                          <span className="text-xs text-muted ml-1">({pixTypeLabels[p.pix_key_type || ""] || p.pix_key_type})</span>
                        </>
                      ) : (
                        <span className="text-xs text-red-400">Sem chave Pix</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border">
                  <td className="pt-3 font-semibold">Total</td>
                  <td className="pt-3 text-center text-muted font-medium">{data.pending_breakdown.reduce((s, p) => s + p.items_count, 0)}</td>
                  <td className="pt-3 text-right text-muted font-medium">{formatPrice(data.pending_breakdown.reduce((s, p) => s + p.own_photos_cents, 0))}</td>
                  <td className="pt-3 text-right text-muted font-medium">{formatPrice(data.pending_breakdown.reduce((s, p) => s + p.commission_cents, 0))}</td>
                  <td className="pt-3 text-right text-muted font-medium">{formatPrice(data.pending_breakdown.reduce((s, p) => s + p.collaborator_cents, 0))}</td>
                  <td className="pt-3 text-right pr-6 font-bold text-yellow-400">{formatPrice(data.total_pending_cents)}</td>
                  <td className="pl-6"></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Batches table */}
      <div className="glass rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-border">
          <h2 className="text-lg font-semibold">Lotes de repasse</h2>
        </div>

        {data.batches.length === 0 ? (
          <div className="text-center py-16">
            <Wallet className="w-12 h-12 text-muted/20 mx-auto mb-4" />
            <p className="text-muted text-sm">
              Nenhum lote de repasse gerado ainda.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-muted">
                  <th className="text-left px-6 py-3 font-medium">Data</th>
                  <th className="text-left px-6 py-3 font-medium">Fotografo</th>
                  <th className="text-center px-6 py-3 font-medium">Itens</th>
                  <th className="text-right px-6 py-3 font-medium">Total</th>
                  <th className="text-left px-6 py-3 font-medium">Chave Pix</th>
                  <th className="text-center px-6 py-3 font-medium">Status</th>
                  <th className="text-center px-6 py-3 font-medium">Acao</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.batches.map((batch: any) => (
                  <tr key={batch.id} className="hover:bg-white/3 transition-colors">
                    <td className="px-6 py-3 whitespace-nowrap">
                      {new Date(batch.created_at).toLocaleDateString("pt-BR", { day: "numeric", month: "short" })}
                    </td>
                    <td className="px-6 py-3">
                      {batch.photographers?.business_name || "Fotografo"}
                    </td>
                    <td className="px-6 py-3 text-center">{batch.items_count}</td>
                    <td className="px-6 py-3 text-right font-semibold text-primary">
                      {formatPrice(batch.total_cents)}
                    </td>
                    <td className="px-6 py-3">
                      <span className="text-xs">{batch.pix_key}</span>
                      <span className="text-xs text-muted ml-1">
                        ({pixTypeLabels[batch.pix_key_type] || batch.pix_key_type})
                      </span>
                    </td>
                    <td className="px-6 py-3 text-center">
                      <span className={`text-xs px-2 py-1 rounded-full ${
                        batch.status === "paid"
                          ? "bg-primary/10 text-primary"
                          : batch.status === "failed"
                          ? "bg-red-400/10 text-red-400"
                          : "bg-yellow-400/10 text-yellow-400"
                      }`}>
                        {batch.status === "paid" ? "Pago" : batch.status === "failed" ? "Falhou" : "Pendente"}
                      </span>
                    </td>
                    <td className="px-6 py-3 text-center">
                      {batch.status === "pending" && (
                        <button
                          onClick={() => handleMarkPaid(batch.id)}
                          disabled={markingPaid === batch.id}
                          className="text-xs bg-primary/10 text-primary hover:bg-primary/20 px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50"
                        >
                          {markingPaid === batch.id ? "..." : "Marcar pago"}
                        </button>
                      )}
                      {batch.status === "paid" && batch.paid_at && (
                        <span className="text-xs text-muted">
                          {new Date(batch.paid_at).toLocaleDateString("pt-BR")}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

// ─── Financeiro Tab ─────────────────────────────────────────

function FinanceiroTab({ data, onRefresh }: { data: FinanceiroData; onRefresh: () => void }) {
  const [showForm, setShowForm] = useState(false);
  const [formLoading, setFormLoading] = useState(false);
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [costDate, setCostDate] = useState("");

  const MONTHS_LABEL = ["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"];

  function formatMonth(m: string) {
    const month = parseInt(m.slice(5, 7), 10);
    const year = m.slice(0, 4);
    return `${MONTHS_LABEL[month - 1]}/${year}`;
  }

  async function handleAddCost() {
    if (!amount || !category.trim()) return;
    setFormLoading(true);
    const res = await fetch("/api/admin/costs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: parseFloat(amount),
        category: category.trim(),
        date: costDate || undefined,
      }),
    });
    if (res.ok) {
      setAmount("");
      setCategory("");
      setCostDate("");
      setShowForm(false);
      onRefresh();
    }
    setFormLoading(false);
  }

  // Running balance (oldest first)
  const monthlyWithRunning = data.monthly_summary.map((m, i, arr) => {
    const runningBalance = arr.slice(0, i + 1).reduce((s, x) => s + x.balance_cents, 0);
    return { ...m, running_balance_cents: runningBalance };
  });
  const monthlyReversed = [...monthlyWithRunning].reverse();

  // Unique categories for autocomplete
  const categories = Array.from(new Set(data.costs.map((c) => c.category)));

  const t = data.totals;
  const balanceColor = t.balance_cents >= 0 ? "text-green-400" : "text-red-400";

  return (
    <>
      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <StatCard icon={TrendingUp} label="Receita (comissão 7%)" value={formatPrice(t.revenue_cents)} accent="text-primary" />
        <StatCard icon={Receipt} label="Custos totais" value={formatPrice(t.costs_cents)} accent="text-red-400" />
        <StatCard icon={DollarSign} label="Saldo atual" value={formatPrice(t.balance_cents)} accent={balanceColor} />
        <div className="glass rounded-2xl p-5 flex items-center justify-center">
          <button
            onClick={() => setShowForm(!showForm)}
            className="bg-primary hover:bg-primary-dark text-white px-6 py-3 rounded-xl text-sm font-medium transition-colors flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            Adicionar custo
          </button>
        </div>
      </div>

      {/* Add cost form */}
      {showForm && (
        <div className="glass rounded-2xl p-6 mb-8">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <Plus className="w-4 h-4 text-primary" /> Novo custo
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="text-xs text-muted block mb-1">Valor (R$)</label>
              <input
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                step="0.01"
                min="0"
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs text-muted block mb-1">Categoria</label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Ex: Servidor, Domínio, Marketing"
                list="cost-categories"
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary"
              />
              {categories.length > 0 && (
                <datalist id="cost-categories">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              )}
            </div>
            <div>
              <label className="text-xs text-muted block mb-1">Data (opcional, padrão: hoje)</label>
              <input
                type="date"
                value={costDate}
                onChange={(e) => setCostDate(e.target.value)}
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary [color-scheme:dark]"
              />
            </div>
          </div>
          <div className="flex gap-3 mt-5">
            <button
              onClick={handleAddCost}
              disabled={formLoading || !amount || !category.trim()}
              className="flex items-center gap-2 bg-primary hover:bg-primary-dark text-white px-5 py-2.5 rounded-xl text-sm font-medium transition-colors disabled:opacity-50"
            >
              {formLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Salvar
            </button>
            <button
              onClick={() => setShowForm(false)}
              className="px-5 py-2.5 text-sm text-muted hover:text-white transition-colors"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Monthly chart */}
      {data.monthly_summary.length > 0 && (
        <div className="glass rounded-2xl p-6 mb-8">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-primary" /> Receita vs Custos por mês
          </h2>
          {(() => {
            const maxVal = Math.max(...data.monthly_summary.flatMap((x) => [x.revenue_cents, x.costs_cents]), 1);
            return (
              <>
                <div className="flex items-center gap-4 mb-3">
                  <div className="flex items-center gap-1.5">
                    <div className="w-2.5 h-2.5 rounded-sm bg-primary" />
                    <span className="text-xs text-muted">Receita (7%)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-2.5 h-2.5 rounded-sm bg-red-400" />
                    <span className="text-xs text-muted">Custos</span>
                  </div>
                </div>
                <div className="flex items-end justify-evenly" style={{ minHeight: 200 }}>
                  {data.monthly_summary.map((m) => {
                    const revPct = Math.max((m.revenue_cents / maxVal) * 100, m.revenue_cents > 0 ? 6 : 2);
                    const costPct = Math.max((m.costs_cents / maxVal) * 100, m.costs_cents > 0 ? 6 : 2);
                    const mo = parseInt(m.month.slice(5, 7), 10);
                    return (
                      <div key={m.month} className="flex flex-col items-center gap-1 flex-1 max-w-[120px]">
                        <div className="flex items-end gap-2 w-full" style={{ height: 160 }}>
                          <div className="flex-1 flex flex-col items-center justify-end h-full">
                            {m.revenue_cents > 0 && (
                              <span className="text-[11px] text-muted mb-0.5">R${(m.revenue_cents / 100).toFixed(0)}</span>
                            )}
                            <div
                              className="w-full rounded-t bg-primary hover:opacity-80 transition-opacity"
                              style={{ height: `${revPct}%` }}
                              title={`Receita: R$${(m.revenue_cents / 100).toFixed(2)}`}
                            />
                          </div>
                          <div className="flex-1 flex flex-col items-center justify-end h-full">
                            {m.costs_cents > 0 && (
                              <span className="text-[11px] text-muted mb-0.5">R${(m.costs_cents / 100).toFixed(0)}</span>
                            )}
                            <div
                              className="w-full rounded-t bg-red-400 hover:opacity-80 transition-opacity"
                              style={{ height: `${costPct}%` }}
                              title={`Custos: R$${(m.costs_cents / 100).toFixed(2)}`}
                            />
                          </div>
                        </div>
                        <span className="text-xs text-muted font-medium">{MONTHS_LABEL[mo - 1]}</span>
                      </div>
                    );
                  })}
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* Monthly table */}
      {monthlyReversed.length > 0 && (
        <div className="glass rounded-2xl p-6 mb-8">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-primary" /> Resumo mensal
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted border-b border-border">
                  <th className="pb-3 font-medium">Mês</th>
                  <th className="pb-3 font-medium text-right">Receita (7%)</th>
                  <th className="pb-3 font-medium text-right">Custos</th>
                  <th className="pb-3 font-medium text-right">Resultado</th>
                  <th className="pb-3 font-medium text-right">Saldo acumulado</th>
                </tr>
              </thead>
              <tbody>
                {monthlyReversed.map((m) => (
                  <tr key={m.month} className="border-b border-border/50 last:border-0">
                    <td className="py-3 font-medium">{formatMonth(m.month)}</td>
                    <td className="py-3 text-right text-primary">{m.revenue_cents > 0 ? formatPrice(m.revenue_cents) : "—"}</td>
                    <td className="py-3 text-right text-red-400">{m.costs_cents > 0 ? formatPrice(m.costs_cents) : "—"}</td>
                    <td className={`py-3 text-right font-medium ${m.balance_cents >= 0 ? "text-green-400" : "text-red-400"}`}>
                      {formatPrice(m.balance_cents)}
                    </td>
                    <td className={`py-3 text-right font-semibold ${m.running_balance_cents >= 0 ? "text-green-400" : "text-red-400"}`}>
                      {formatPrice(m.running_balance_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Individual costs */}
      <div className="glass rounded-2xl p-6">
        <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
          <Receipt className="w-4 h-4 text-primary" /> Custos registrados ({data.costs.length})
        </h2>
        {data.costs.length === 0 ? (
          <div className="text-center py-10">
            <Receipt className="w-12 h-12 text-muted/30 mx-auto mb-4" />
            <p className="text-muted">Nenhum custo registrado ainda.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted border-b border-border">
                  <th className="pb-3 font-medium">Data</th>
                  <th className="pb-3 font-medium">Categoria</th>
                  <th className="pb-3 font-medium text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {data.costs.map((c) => (
                  <tr key={c.id} className="border-b border-border/50 last:border-0">
                    <td className="py-3 text-muted">{new Date(c.created_at).toLocaleDateString("pt-BR")}</td>
                    <td className="py-3">
                      <span className="text-xs bg-white/10 px-2 py-1 rounded-full">{c.category}</span>
                    </td>
                    <td className="py-3 text-right text-red-400 font-medium">{formatPrice(c.amount_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
