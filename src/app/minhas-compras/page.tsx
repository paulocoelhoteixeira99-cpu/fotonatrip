"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatPrice } from "@/lib/cart";
import { getPhotoUrl } from "@/lib/photos";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import Link from "next/link";
import {
  Download,
  ShoppingBag,
  ScanFace,
  Clock,
  CheckCircle,
  XCircle,
  Loader2,
  RefreshCw,
  Film,
} from "lucide-react";
import { formatDuration } from "@/lib/video";

interface OrderWithItems {
  id: string;
  status: string;
  total_cents: number;
  created_at: string;
  items: {
    id: string;
    photo_id: string | null;
    video_id: string | null;
    price_cents: number;
    downloaded_at: string | null;
    photo: {
      storage_path: string;
      watermark_path: string | null;
    } | null;
    video: {
      storage_path: string;
      thumbnail_path: string | null;
      duration_ms: number | null;
    } | null;
  }[];
}

export default function MinhasComprasPage() {
  const [orders, setOrders] = useState<OrderWithItems[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [checkingPayment, setCheckingPayment] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});
  const supabase = createClient();

  useEffect(() => {
    loadOrders();
  }, []);

  async function loadOrders() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { data } = await supabase
      .from("orders")
      .select(`
        id, status, total_cents, created_at, payment_id,
        order_items (
          id, photo_id, video_id, price_cents, downloaded_at,
          photos:photo_id (storage_path, watermark_path),
          videos:video_id (storage_path, thumbnail_path, duration_ms)
        )
      `)
      .eq("client_id", user.id)
      .order("created_at", { ascending: false });

    if (data) {
      // Hide pending orders older than 1 hour (abandoned checkouts)
      const oneHourAgo = Date.now() - 60 * 60 * 1000;
      const filtered = data.filter((order: any) => {
        if (order.status === "pending" && new Date(order.created_at).getTime() < oneHourAgo) {
          return false;
        }
        return true;
      });

      const mapped = filtered.map((order: any) => ({
        ...order,
        items: order.order_items?.map((item: any) => ({
          ...item,
          photo: item.photos || null,
          video: item.videos || null,
        })) || [],
      }));
      setOrders(mapped);
    }
    setLoading(false);
  }

  async function handleDownload(item: OrderWithItems["items"][0]) {
    const isVideo = !!item.video_id;

    if (isVideo) {
      // Video: download with progress tracking
      const itemKey = item.id;
      setDownloadProgress((prev) => ({ ...prev, [itemKey]: 0 }));

      try {
        // Get CDN URL from API (validates permissions)
        const apiRes = await fetch(`/api/download?video_id=${item.video_id}`);
        if (!apiRes.ok) throw new Error("Download failed");
        const { url } = await apiRes.json();

        // Fetch directly from CDN (bypasses Vercel bandwidth)
        const response = await fetch(url);
        if (!response.ok) throw new Error("Download failed");

        const contentLength = Number(response.headers.get("Content-Length"));
        const reader = response.body!.getReader();
        const chunks: BlobPart[] = [];
        let loaded = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          loaded += value.length;
          if (contentLength > 0) {
            setDownloadProgress((prev) => ({
              ...prev,
              [itemKey]: Math.round((loaded / contentLength) * 100),
            }));
          }
        }

        const blob = new Blob(chunks, { type: "video/mp4" });
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = `fotonatrip-${item.video_id!.slice(0, 8)}.mp4`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(blobUrl);

        setDownloadProgress((prev) => ({ ...prev, [itemKey]: 100 }));
        setTimeout(() => {
          setDownloadProgress((prev) => {
            const next = { ...prev };
            delete next[itemKey];
            return next;
          });
        }, 2000);
      } catch {
        alert("Erro no download. Tente novamente.");
        setDownloadProgress((prev) => {
          const next = { ...prev };
          delete next[itemKey];
          return next;
        });
      }
    } else {
      // Photo: get URL from API, fetch directly from CDN
      setDownloading(item.id);
      try {
        const apiRes = await fetch(`/api/download?photo_id=${item.photo_id}`);
        if (!apiRes.ok) throw new Error("Download failed");
        const { url } = await apiRes.json();

        const response = await fetch(url);
        if (!response.ok) throw new Error("Download failed");
        const blob = await response.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = `fotonatrip-${item.photo_id!.slice(0, 8)}.jpg`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(blobUrl);
      } catch {
        if (item.photo) {
          const photoUrl = getPhotoUrl(item.photo.storage_path);
          window.open(photoUrl, "_blank");
        }
      }
      setDownloading(null);
    }
  }

  const [checkMessage, setCheckMessage] = useState<string | null>(null);

  async function handleCheckPayment(orderId: string) {
    setCheckingPayment(orderId);
    setCheckMessage(null);
    try {
      const res = await fetch(`/api/check-payment?order_id=${orderId}`);
      const data = await res.json();
      if (res.ok) {
        if (data.status === "paid") {
          setOrders((prev) =>
            prev.map((o) => (o.id === orderId ? { ...o, status: "paid" } : o))
          );
          setCheckMessage("Pagamento confirmado!");
        } else if (data.status === "pending") {
          setCheckMessage("Pagamento ainda não confirmado. Tente novamente em alguns minutos.");
        } else {
          setOrders((prev) =>
            prev.map((o) => (o.id === orderId ? { ...o, status: data.status } : o))
          );
        }
      } else {
        setCheckMessage(data.error || "Erro ao verificar pagamento.");
      }
    } catch {
      setCheckMessage("Erro de conexão. Tente novamente.");
    }
    setCheckingPayment(null);
    setTimeout(() => setCheckMessage(null), 5000);
  }

  const statusConfig: Record<string, { icon: typeof CheckCircle; label: string; color: string }> = {
    paid: { icon: CheckCircle, label: "Pago", color: "text-primary" },
    pending: { icon: Clock, label: "Pendente", color: "text-yellow-400" },
    failed: { icon: XCircle, label: "Falhou", color: "text-red-400" },
    refunded: { icon: XCircle, label: "Reembolsado", color: "text-muted" },
  };

  return (
    <>
      <Header />
      <main className="min-h-screen pt-28 pb-20">
        <div className="max-w-4xl mx-auto px-6">
          <h1 className="text-3xl font-bold mb-2 flex items-center gap-3">
            <ShoppingBag className="w-7 h-7 text-primary" />
            Minhas compras
          </h1>
          <p className="text-muted mb-10">
            Suas fotos compradas e downloads disponíveis.
          </p>

          {loading ? (
            <div className="flex justify-center py-20">
              <Loader2 className="w-8 h-8 animate-spin text-primary" />
            </div>
          ) : orders.length === 0 ? (
            <div className="glass rounded-3xl p-16 text-center">
              <ShoppingBag className="w-16 h-16 text-muted/20 mx-auto mb-6" />
              <p className="text-muted mb-6">
                Você ainda não fez nenhuma compra.
              </p>
              <Link
                href="/buscar"
                className="inline-flex items-center gap-2 bg-primary hover:bg-primary-dark text-white px-6 py-3 rounded-xl font-medium transition-colors"
              >
                <ScanFace className="w-5 h-5" />
                Buscar minhas fotos
              </Link>
            </div>
          ) : (
            <div className="space-y-6">
              {orders.map((order) => {
                const cfg = statusConfig[order.status] || statusConfig.pending;
                const StatusIcon = cfg.icon;

                return (
                  <div key={order.id} className="glass rounded-2xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium">
                          Pedido #{order.id.slice(0, 8)}
                        </p>
                        <p className="text-xs text-muted">
                          {new Date(order.created_at).toLocaleDateString("pt-BR", {
                            day: "numeric",
                            month: "long",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>
                      <div className="flex items-center gap-4">
                        <span className={`flex items-center gap-1.5 text-sm ${cfg.color}`}>
                          <StatusIcon className="w-4 h-4" />
                          {cfg.label}
                        </span>
                        {order.status === "pending" && (
                          <button
                            onClick={() => handleCheckPayment(order.id)}
                            disabled={checkingPayment === order.id}
                            className="flex items-center gap-1.5 text-xs text-primary hover:text-primary-dark transition-colors disabled:opacity-50"
                          >
                            {checkingPayment === order.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3.5 h-3.5" />
                            )}
                            Verificar
                          </button>
                        )}
                        <span className="text-sm font-semibold">
                          {formatPrice(order.total_cents)}
                        </span>
                      </div>
                    </div>

                    {checkMessage && (checkingPayment === order.id || order.status === "pending") && (
                      <div className={`mx-4 mt-3 text-xs rounded-lg px-3 py-2 ${
                        checkMessage.includes("confirmado")
                          ? "text-primary bg-primary/10"
                          : "text-yellow-400 bg-yellow-400/10"
                      }`}>
                        {checkMessage}
                      </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 p-4">
                      {order.items.map((item) => {
                        const isVideo = !!item.video_id;
                        const thumbUrl = isVideo
                          ? (item.video?.thumbnail_path ? getPhotoUrl(item.video.thumbnail_path) : "")
                          : (item.photo?.watermark_path || item.photo?.storage_path
                              ? getPhotoUrl(item.photo.watermark_path || item.photo.storage_path!)
                              : "");
                        const progress = downloadProgress[item.id];

                        return (
                          <div key={item.id} className="flex flex-col gap-2">
                            <div className={`relative group ${isVideo ? "aspect-video" : "aspect-[3/4]"} rounded-xl overflow-hidden bg-surface-light`}>
                              {thumbUrl && (
                                <img
                                  src={thumbUrl}
                                  alt=""
                                  className={`w-full h-full object-cover ${isVideo ? "object-top" : ""}`}
                                  loading="lazy"
                                />
                              )}
                              {isVideo && (
                                <div className="absolute top-2 left-2 bg-black/60 text-white text-[10px] px-2 py-0.5 rounded flex items-center gap-1">
                                  <Film className="w-3 h-3" />
                                  {item.video?.duration_ms ? formatDuration(item.video.duration_ms) : "Video"}
                                </div>
                              )}
                              {/* Desktop hover overlay */}
                              {order.status === "paid" && progress === undefined && (
                                <button
                                  onClick={() => handleDownload(item)}
                                  disabled={downloading === item.id}
                                  className="absolute inset-0 items-center justify-center bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity rounded-xl hidden md:flex"
                                >
                                  {downloading === item.id ? (
                                    <Loader2 className="w-6 h-6 text-white animate-spin" />
                                  ) : (
                                    <div className="flex flex-col items-center gap-1">
                                      <Download className="w-6 h-6 text-white" />
                                      <span className="text-white text-xs font-medium">
                                        Baixar{isVideo ? " vídeo" : ""}
                                      </span>
                                    </div>
                                  )}
                                </button>
                              )}
                              {progress !== undefined && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 rounded-xl">
                                  {progress < 100 ? (
                                    <>
                                      <Loader2 className="w-6 h-6 text-primary animate-spin mb-2" />
                                      <span className="text-white text-sm font-medium">{progress}%</span>
                                      <div className="w-3/4 h-1.5 bg-white/20 rounded-full mt-2 overflow-hidden">
                                        <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${progress}%` }} />
                                      </div>
                                    </>
                                  ) : (
                                    <>
                                      <CheckCircle className="w-6 h-6 text-primary mb-1" />
                                      <span className="text-primary text-xs font-medium">Download concluído!</span>
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                            {/* Always-visible download button */}
                            {order.status === "paid" && (
                              <button
                                onClick={() => handleDownload(item)}
                                disabled={downloading === item.id || progress !== undefined}
                                className="flex items-center justify-center gap-1.5 bg-primary/10 hover:bg-primary/20 text-primary py-2 rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
                              >
                                {downloading === item.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Download className="w-3.5 h-3.5" />
                                )}
                                Baixar{isVideo ? " vídeo" : ""}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
