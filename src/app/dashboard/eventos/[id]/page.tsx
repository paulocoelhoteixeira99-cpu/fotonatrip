"use client";

import { useEffect, useState, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { processPhoto } from "@/lib/face-recognition";
import { getPhotoUrl, deletePhotoFiles } from "@/lib/photos";
import { uploadVideo, validateVideoFile, formatDuration } from "@/lib/video";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  ImagePlus,
  Loader2,
  CalendarDays,
  MapPin,
  ImageIcon,
  Trash2,
  ScanFace,
  Star,
  X,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  Link2,
  Copy,
  Check,
  QrCode,
  Download,
  CalendarClock,
  Package,
  Pencil,
  AlertTriangle,
  Users,
  UserMinus,
  RefreshCw,
  Info,
  Film,
  Hash,
} from "lucide-react";
import { QRCodeCanvas } from "qrcode.react";

const BRAZILIAN_STATES = [
  { uf: "AC", name: "Acre" }, { uf: "AL", name: "Alagoas" }, { uf: "AP", name: "Amapá" },
  { uf: "AM", name: "Amazonas" }, { uf: "BA", name: "Bahia" }, { uf: "CE", name: "Ceará" },
  { uf: "DF", name: "Distrito Federal" }, { uf: "ES", name: "Espírito Santo" }, { uf: "GO", name: "Goiás" },
  { uf: "MA", name: "Maranhão" }, { uf: "MT", name: "Mato Grosso" }, { uf: "MS", name: "Mato Grosso do Sul" },
  { uf: "MG", name: "Minas Gerais" }, { uf: "PA", name: "Pará" }, { uf: "PB", name: "Paraíba" },
  { uf: "PR", name: "Paraná" }, { uf: "PE", name: "Pernambuco" }, { uf: "PI", name: "Piauí" },
  { uf: "RJ", name: "Rio de Janeiro" }, { uf: "RN", name: "Rio Grande do Norte" },
  { uf: "RS", name: "Rio Grande do Sul" }, { uf: "RO", name: "Rondônia" }, { uf: "RR", name: "Roraima" },
  { uf: "SC", name: "Santa Catarina" }, { uf: "SP", name: "São Paulo" }, { uf: "SE", name: "Sergipe" },
  { uf: "TO", name: "Tocantins" },
];

const PHOTOS_PER_PAGE = 60;

interface Event {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  city: string | null;
  state: string | null;
  event_date: string | null;
  event_date_end: string | null;
  photo_count: number;
  status: string;
  scheduled_at: string | null;
  cover_url: string | null;
  price_per_photo_cents: number;
  package_price_cents: number | null;
  video_price_cents: number | null;
  video_count: number;
  search_type: "face" | "number" | "both";
  is_shared: boolean;
  invite_code: string | null;
  collaborator_commission_pct: number;
  photographer_id: string;
}

interface Photo {
  id: string;
  thumbnail_path: string | null;
  watermark_path: string | null;
  storage_path: string;
  original_filename: string | null;
  status: string;
  created_at: string;
  photographer_id: string;
}

interface VideoItem {
  id: string;
  thumbnail_path: string | null;
  watermark_path: string | null;
  storage_path: string;
  original_filename: string | null;
  duration_ms: number | null;
  status: string;
  created_at: string;
  photographer_id: string;
}

export default function EventoDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [event, setEvent] = useState<Event | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ done: 0, total: 0 });
  const abortRef = useRef<AbortController | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<Photo | null>(null);
  const [photoToDelete, setPhotoToDelete] = useState<string | null>(null);
  const [coverToConfirm, setCoverToConfirm] = useState<string | null>(null);
  const [deletingPhoto, setDeletingPhoto] = useState(false);
  const [priceInput, setPriceInput] = useState("");
  const [packagePriceInput, setPackagePriceInput] = useState("");
  const [videoPriceInput, setVideoPriceInput] = useState("");
  const [savingPrice, setSavingPrice] = useState(false);
  const [priceSaved, setPriceSaved] = useState(true);
  const [scheduledAt, setScheduledAt] = useState("");
  const [copied, setCopied] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState("");
  const [editForm, setEditForm] = useState({ description: "", location: "", city: "", state: "", event_date: "", event_date_end: "" });
  const [savingEdit, setSavingEdit] = useState(false);
  const [cities, setCities] = useState<string[]>([]);
  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[]>([]);
  const [duplicatePhotos, setDuplicatePhotos] = useState<{ filename: string; photoId: string; storagePath: string; watermarkPath: string }[]>([]);
  const [showDupModal, setShowDupModal] = useState(false);
  const [collaborators, setCollaborators] = useState<{ id: string; photographer_id: string; name: string | null; accepted_at: string }[]>([]);
  const [photographerNames, setPhotographerNames] = useState<Map<string, string>>(new Map());
  const [inviteCopied, setInviteCopied] = useState(false);
  const [commissionInput, setCommissionInput] = useState("");
  const [savingCommission, setSavingCommission] = useState(false);
  const [commissionSaved, setCommissionSaved] = useState(true);
  const [regeneratingLink, setRegeneratingLink] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [photoFilter, setPhotoFilter] = useState<string>("all");
  const [totalPhotos, setTotalPhotos] = useState(0);
  const [page, setPage] = useState(0);
  const [photographerCounts, setPhotographerCounts] = useState<Map<string, number>>(new Map());
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [videoPage, setVideoPage] = useState(0);
  const [totalVideos, setTotalVideos] = useState(0);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [videoUploadProgress, setVideoUploadProgress] = useState(0);
  const [videoUploadFile, setVideoUploadFile] = useState("");
  const [videoUploadDone, setVideoUploadDone] = useState(0);
  const [videoUploadTotal, setVideoUploadTotal] = useState(0);
  const [activeTab, setActiveTab] = useState<"photos" | "videos">("photos");
  const [uploadingCover, setUploadingCover] = useState(false);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const uploadProgressRef = useRef<HTMLDivElement | null>(null);
  const videoUploadProgressRef = useRef<HTMLDivElement | null>(null);
  const supabase = createClient();
  const router = useRouter();

  useEffect(() => {
    async function load() {
      const { data: eventData } = await supabase
        .from("events")
        .select("*")
        .eq("id", id)
        .single();

      if (!eventData) {
        router.push("/dashboard/eventos");
        return;
      }

      const { data: { user } } = await supabase.auth.getUser();
      if (user) setCurrentUserId(user.id);

      setEvent(eventData);
      setPriceInput((eventData.price_per_photo_cents / 100).toFixed(2).replace(".", ","));
      if (eventData.package_price_cents) {
        setPackagePriceInput((eventData.package_price_cents / 100).toFixed(2).replace(".", ","));
      }
      if (eventData.video_price_cents) {
        setVideoPriceInput((eventData.video_price_cents / 100).toFixed(2).replace(".", ","));
      }
      setCommissionInput(String(eventData.collaborator_commission_pct || 0));

      if (eventData.scheduled_at) {
        // Convert UTC to local datetime-local format
        const local = new Date(eventData.scheduled_at);
        const pad = (n: number) => String(n).padStart(2, "0");
        setScheduledAt(`${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}T${pad(local.getHours())}:${pad(local.getMinutes())}`);
      }

      // Load collaborators first (needed for counts and names)
      let collabList: typeof collaborators = [];
      if (eventData.is_shared) {
        const { data: collabs } = await supabase
          .from("event_collaborators")
          .select("id, photographer_id, accepted_at")
          .eq("event_id", id);

        if (collabs && collabs.length > 0) {
          const photographerIds = collabs.map((c) => c.photographer_id);
          const { data: profiles } = await supabase
            .from("profiles")
            .select("id, full_name")
            .in("id", photographerIds);

          const profileMap = new Map((profiles || []).map((p) => [p.id, p.full_name]));
          collabList = collabs.map((c) => ({
            id: c.id,
            photographer_id: c.photographer_id,
            name: profileMap.get(c.photographer_id) || null,
            accepted_at: c.accepted_at,
          }));
          setCollaborators(collabList);
        }
      }

      // Total photo count (bypasses Supabase 1000 row limit)
      const { count: totalCount } = await supabase
        .from("photos")
        .select("*", { count: "exact", head: true })
        .eq("event_id", id);
      setTotalPhotos(totalCount || 0);

      // First page of photos
      const { data: photosData } = await supabase
        .from("photos")
        .select("*")
        .eq("event_id", id)
        .order("created_at", { ascending: false })
        .range(0, PHOTOS_PER_PAGE - 1);
      setPhotos(photosData || []);

      // Load photographer names for all relevant photographers
      const nameIds = eventData.is_shared
        ? [...new Set([eventData.photographer_id, ...collabList.map(c => c.photographer_id)])]
        : photosData && photosData.length > 0
          ? [...new Set(photosData.map((p: Photo) => p.photographer_id))]
          : [];
      if (nameIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, full_name")
          .in("id", nameIds);
        if (profiles) {
          setPhotographerNames(new Map(profiles.map((p) => [p.id, p.full_name || "Fotógrafo"])));
        }
      }

      // Per-photographer counts for shared events (for filter tabs)
      if (eventData.is_shared) {
        const pIds = [...new Set([eventData.photographer_id, ...collabList.map(c => c.photographer_id)])];
        const counts = new Map<string, number>();
        await Promise.all(pIds.map(async (pid) => {
          const { count } = await supabase
            .from("photos")
            .select("*", { count: "exact", head: true })
            .eq("event_id", id)
            .eq("photographer_id", pid);
          counts.set(pid, count || 0);
        }));
        setPhotographerCounts(counts);
      }

      loadVideos();
      setLoading(false);
    }

    load();
  }, [id]);

  // Poll for processing videos status every 10s
  useEffect(() => {
    const hasProcessing = videos.some((v) => v.status === "processing");
    if (!hasProcessing) return;

    const interval = setInterval(async () => {
      const { data } = await supabase
        .from("videos")
        .select("id, status")
        .eq("event_id", id)
        .eq("status", "processing");

      if (!data || data.length === 0) {
        // All done processing — reload full video list
        loadVideos();
        clearInterval(interval);
      } else {
        // Some finished — reload to update UI
        loadVideos();
      }
    }, 10000);

    return () => clearInterval(interval);
  }, [videos]);

  // Auto-switch tab + scroll to progress when upload starts
  useEffect(() => {
    if (uploading) {
      setActiveTab("photos");
      // Wait for tab switch render, then scroll
      requestAnimationFrame(() => {
        uploadProgressRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
  }, [uploading]);

  useEffect(() => {
    if (uploadingVideo) {
      setActiveTab("videos");
      requestAnimationFrame(() => {
        videoUploadProgressRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
  }, [uploadingVideo]);

  async function fetchPhotosPage(pageNum: number, filter: string) {
    setLoadingPhotos(true);
    const from = pageNum * PHOTOS_PER_PAGE;
    const to = from + PHOTOS_PER_PAGE - 1;

    let query = supabase
      .from("photos")
      .select("*")
      .eq("event_id", id)
      .order("created_at", { ascending: false });

    if (filter !== "all") {
      query = query.eq("photographer_id", filter);
    }

    const { data } = await query.range(from, to);
    setPhotos(data || []);
    setPage(pageNum);
    setLoadingPhotos(false);
  }

  async function reloadPhotosAndCounts() {
    // Refresh total count
    const { count: total } = await supabase
      .from("photos")
      .select("*", { count: "exact", head: true })
      .eq("event_id", id);
    setTotalPhotos(total || 0);

    // Refresh per-photographer counts for shared events
    if (event?.is_shared) {
      const pIds = [...new Set([event.photographer_id, ...collaborators.map(c => c.photographer_id)])];
      const counts = new Map<string, number>();
      await Promise.all(pIds.map(async (pid) => {
        const { count } = await supabase
          .from("photos")
          .select("*", { count: "exact", head: true })
          .eq("event_id", id)
          .eq("photographer_id", pid);
        counts.set(pid, count || 0);
      }));
      setPhotographerCounts(counts);
    }

    // Reset to page 0 with "all" filter
    setPhotoFilter("all");
    setPage(0);
    const { data } = await supabase
      .from("photos")
      .select("*")
      .eq("event_id", id)
      .order("created_at", { ascending: false })
      .range(0, PHOTOS_PER_PAGE - 1);
    setPhotos(data || []);
  }

  const VIDEOS_PER_PAGE = 20;

  async function loadVideos() {
    const { data, count } = await supabase
      .from("videos")
      .select("id, storage_path, watermark_path, thumbnail_path, original_filename, duration_ms, status, created_at, photographer_id", { count: "exact" })
      .eq("event_id", id)
      .order("created_at", { ascending: false })
      .range(videoPage * VIDEOS_PER_PAGE, (videoPage + 1) * VIDEOS_PER_PAGE - 1);

    setVideos(data || []);
    setTotalVideos(count || 0);
  }

  async function handleVideoSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const fileList = Array.from(files);
    e.target.value = "";

    // Validate all files first
    const errors: string[] = [];
    const validFiles: File[] = [];
    for (const file of fileList) {
      const err = validateVideoFile(file);
      if (err) {
        errors.push(`${file.name}: ${err}`);
      } else {
        validFiles.push(file);
      }
    }
    if (errors.length > 0) {
      alert(errors.join("\n"));
    }
    if (validFiles.length === 0) return;

    setUploadingVideo(true);
    setVideoUploadDone(0);
    setVideoUploadTotal(validFiles.length);

    // Upload sequentially (one at a time)
    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i];
      setVideoUploadFile(file.name);
      setVideoUploadProgress(0);
      setVideoUploadDone(i);

      try {
        const result = await uploadVideo(
          file,
          currentUserId!,
          id as string,
          undefined,
          (pct) => setVideoUploadProgress(pct)
        );

        if (!result) continue;

        await supabase.from("videos").insert({
          event_id: id,
          photographer_id: currentUserId,
          storage_path: result.original_path,
          thumbnail_path: result.thumbnail_path,
          original_filename: file.name,
          file_size: result.file_size,
          duration_ms: result.duration_ms,
          status: "processing",
        });

        await loadVideos();
      } catch (err: any) {
        alert(`${file.name}: ${err.message || "Erro ao enviar vídeo"}`);
      }
    }

    setUploadingVideo(false);
    setVideoUploadProgress(0);
    setVideoUploadFile("");
    setVideoUploadDone(0);
    setVideoUploadTotal(0);
  }

  async function handleDeleteVideo(video: VideoItem) {
    if (!confirm("Tem certeza que deseja excluir este video?")) return;

    const { data: soldItems } = await supabase
      .from("order_items")
      .select("id, orders!inner(status)")
      .eq("video_id", video.id)
      .eq("orders.status", "paid")
      .limit(1);

    if (soldItems && soldItems.length > 0) {
      alert("Este video ja foi vendido e nao pode ser excluido.");
      return;
    }

    const paths = [video.storage_path];
    if (video.watermark_path) paths.push(video.watermark_path);
    if (video.thumbnail_path) paths.push(video.thumbnail_path);
    await deletePhotoFiles(paths);

    await supabase.from("videos").delete().eq("id", video.id);
    await loadVideos();
  }

  async function saveTitle() {
    if (!event || !titleInput.trim()) return;
    await supabase.from("events").update({ title: titleInput.trim() }).eq("id", event.id);
    setEvent({ ...event, title: titleInput.trim() });
    setEditingTitle(false);
  }

  function startEditing() {
    if (!event) return;
    setEditForm({
      description: event.description || "",
      location: event.location || "",
      city: event.city || "",
      state: event.state || "",
      event_date: event.event_date || "",
      event_date_end: event.event_date_end || "",
    });
    if (event.state) fetchCities(event.state);
    setEditing(true);
  }

  async function saveEdit() {
    if (!event) return;
    setSavingEdit(true);
    await supabase.from("events").update({
      description: editForm.description.trim() || null,
      location: editForm.location.trim() || null,
      city: editForm.city.trim() || null,
      state: editForm.state || null,
      event_date: editForm.event_date || null,
      event_date_end: editForm.event_date_end || null,
    }).eq("id", event.id);
    setEvent({
      ...event,
      description: editForm.description.trim() || null,
      location: editForm.location.trim() || null,
      city: editForm.city.trim() || null,
      state: editForm.state || null,
      event_date: editForm.event_date || null,
      event_date_end: editForm.event_date_end || null,
    });
    setSavingEdit(false);
    setEditing(false);
  }

  async function fetchCities(uf: string) {
    if (!uf) { setCities([]); return; }
    try {
      const res = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios?orderBy=nome`);
      const data = await res.json();
      setCities(data.map((m: { nome: string }) => m.nome));
    } catch {
      setCities([]);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0 || !event) return;

    const fileList = Array.from(files);
    const filenames = fileList.map((f) => f.name);

    // Batch duplicate check to avoid URL length limit with large uploads
    const BATCH_SIZE = 50;
    const existing: { id: string; original_filename: string; storage_path: string; watermark_path: string }[] = [];
    for (let i = 0; i < filenames.length; i += BATCH_SIZE) {
      const batch = filenames.slice(i, i + BATCH_SIZE);
      const { data } = await supabase
        .from("photos")
        .select("id, original_filename, storage_path, watermark_path")
        .eq("event_id", event.id)
        .in("original_filename", batch);
      if (data) existing.push(...data);
    }

    if (existing.length > 0) {
      setPendingUploadFiles(fileList);
      setDuplicatePhotos(
        existing.map((p) => ({
          filename: p.original_filename,
          photoId: p.id,
          storagePath: p.storage_path,
          watermarkPath: p.watermark_path,
        }))
      );
      setShowDupModal(true);
      e.target.value = "";
      return;
    }

    e.target.value = "";
    startUpload(fileList);
  }

  async function handleDupReplace() {
    setShowDupModal(false);

    const photoIds = duplicatePhotos.map((d) => d.photoId);

    // Check if any duplicate has order_items (sold photos can't be replaced)
    const { count: soldCount } = await supabase
      .from("order_items")
      .select("id", { count: "exact", head: true })
      .in("photo_id", photoIds);

    if (soldCount && soldCount > 0) {
      alert("Algumas fotos duplicadas possuem pedidos vinculados e não podem ser substituídas. Use 'Pular' para enviar apenas as novas.");
      setDuplicatePhotos([]);
      setPendingUploadFiles([]);
      return;
    }

    const paths = duplicatePhotos.flatMap((d) =>
      [d.storagePath, d.watermarkPath].filter(Boolean)
    );

    const { error } = await supabase.from("photos").delete().in("id", photoIds);
    if (error) {
      alert("Erro ao substituir fotos. Tente novamente.");
      setDuplicatePhotos([]);
      setPendingUploadFiles([]);
      return;
    }

    if (paths.length > 0) await deletePhotoFiles(paths);

    setPhotos((prev) => prev.filter((p) => !photoIds.includes(p.id)));

    const filesToUpload = [...pendingUploadFiles];
    setDuplicatePhotos([]);
    setPendingUploadFiles([]);
    startUpload(filesToUpload);
  }

  function handleDupSkip() {
    setShowDupModal(false);

    const dupNames = new Set(duplicatePhotos.map((d) => d.filename));
    const remaining = pendingUploadFiles.filter((f) => !dupNames.has(f.name));

    setDuplicatePhotos([]);
    setPendingUploadFiles([]);

    if (remaining.length > 0) {
      startUpload(remaining);
    }
  }

  function handleDupCancel() {
    setShowDupModal(false);
    setDuplicatePhotos([]);
    setPendingUploadFiles([]);
  }

  async function startUpload(fileList: File[]) {
    if (!event || fileList.length === 0) return;

    setUploading(true);
    setUploadProgress({ done: 0, total: fileList.length });

    const abort = new AbortController();
    abortRef.current = abort;

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    let doneCount = 0;
    const CONCURRENT = 3;

    async function uploadOne(file: File) {
      if (abort.signal.aborted) return;

      const result = await processPhoto(file, user!.id, event!.id, abort.signal, event!.search_type);

      if (!result) {
        doneCount++;
        setUploadProgress({ done: doneCount, total: fileList.length });
        return;
      }

      const { data: photoData } = await supabase
        .from("photos")
        .insert({
          event_id: event!.id,
          photographer_id: user!.id,
          storage_path: result.original_path,
          watermark_path: result.watermark_path,
          original_filename: file.name,
          file_size: result.file_size,
          status: "ready",
          processed_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (photoData && result.embeddings.length > 0) {
        // Insert one at a time to avoid HNSW index timeout on batch inserts
        for (const face of result.embeddings) {
          await supabase.from("face_embeddings").insert({
            photo_id: photoData.id,
            embedding: `[${face.embedding.join(",")}]`,
            bbox_x: face.bbox[0],
            bbox_y: face.bbox[1],
            bbox_w: face.bbox[2] - face.bbox[0],
            bbox_h: face.bbox[3] - face.bbox[1],
          });
        }
      }

      // Insert detected numbers (OCR)
      if (photoData && result.detected_numbers && result.detected_numbers.length > 0) {
        for (const num of result.detected_numbers) {
          await supabase.from("photo_numbers").insert({
            photo_id: photoData.id,
            event_id: event!.id,
            detected_number: num.number,
            confidence: num.confidence,
            bbox_x: num.bbox[0],
            bbox_y: num.bbox[1],
            bbox_w: num.bbox[2],
            bbox_h: num.bbox[3],
          });
        }
      }

      doneCount++;
      setUploadProgress({ done: doneCount, total: fileList.length });
    }

    // Process in parallel with concurrency limit
    const queue = [...fileList];
    const workers = Array.from({ length: CONCURRENT }, async () => {
      while (queue.length > 0 && !abort.signal.aborted) {
        const file = queue.shift()!;
        try {
          await uploadOne(file);
        } catch (err) {
          if ((err as Error).name !== "AbortError") {
            console.error("Upload error:", err);
          }
          doneCount++;
          setUploadProgress({ done: doneCount, total: fileList.length });
        }
      }
    });

    await Promise.all(workers);
    abortRef.current = null;

    // Reload photos with correct counts
    await reloadPhotosAndCounts();
    setUploading(false);
  }

  function cancelUpload() {
    abortRef.current?.abort();
    abortRef.current = null;
    setUploading(false);
  }

  async function handleSetCover(storagePath: string) {
    if (!event) return;
    const url = getPhotoUrl(storagePath);
    await supabase.from("events").update({ cover_url: url }).eq("id", event.id);
    setEvent({ ...event, cover_url: url });
    setCoverToConfirm(null);
  }

  async function handleUploadCover(file: File) {
    if (!event) return;
    setUploadingCover(true);
    try {
      const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
      const API_KEY = process.env.NEXT_PUBLIC_API_KEY || "";
      const formData = new FormData();
      formData.append("file", file);
      formData.append("photographer_id", event.photographer_id);
      formData.append("event_id", event.id);
      const res = await fetch(`${API_URL}/upload-cover`, {
        method: "POST",
        headers: { Authorization: `Bearer ${API_KEY}` },
        body: formData,
      });
      if (res.ok) {
        const { cover_url } = await res.json();
        await supabase.from("events").update({ cover_url }).eq("id", event.id);
        setEvent({ ...event, cover_url });
      }
    } catch {
      // silent fail
    } finally {
      setUploadingCover(false);
    }
  }

  async function confirmDeletePhoto() {
    if (!photoToDelete) return;
    setDeletingPhoto(true);
    const photo = photos.find((p) => p.id === photoToDelete);

    // Check for order_items linked to this photo (FK would block delete)
    const { count: soldCount } = await supabase
      .from("order_items")
      .select("id", { count: "exact", head: true })
      .eq("photo_id", photoToDelete);

    if (soldCount && soldCount > 0) {
      alert("Esta foto possui pedidos vinculados e não pode ser excluída.");
      setPhotoToDelete(null);
      setDeletingPhoto(false);
      return;
    }

    const { error } = await supabase.from("photos").delete().eq("id", photoToDelete);
    if (error) {
      alert("Erro ao excluir foto. Tente novamente.");
      setPhotoToDelete(null);
      setDeletingPhoto(false);
      return;
    }

    if (photo) {
      const paths = [photo.storage_path];
      if (photo.watermark_path) paths.push(photo.watermark_path);
      deletePhotoFiles(paths);

      // If deleted photo was the cover, pick another or clear
      if (event && event.cover_url === getPhotoUrl(photo.storage_path)) {
        const remaining = photos.filter((p) => p.id !== photoToDelete);
        const newCoverUrl = remaining.length > 0 ? getPhotoUrl(remaining[0].storage_path) : null;
        await supabase.from("events").update({ cover_url: newCoverUrl }).eq("id", event.id);
        setEvent({ ...event, cover_url: newCoverUrl });
      }
    }
    // Update counts
    setTotalPhotos((prev) => Math.max(0, prev - 1));
    if (photo && event?.is_shared) {
      setPhotographerCounts((prev) => {
        const next = new Map(prev);
        const cur = next.get(photo.photographer_id) || 0;
        next.set(photo.photographer_id, Math.max(0, cur - 1));
        return next;
      });
    }

    const remaining = photos.filter((p) => p.id !== photoToDelete);
    setPhotos(remaining);

    // If page becomes empty, go to previous page
    if (remaining.length === 0 && page > 0) {
      fetchPhotosPage(page - 1, photoFilter);
    }

    if (previewPhoto?.id === photoToDelete) setPreviewPhoto(null);
    setPhotoToDelete(null);
    setDeletingPhoto(false);
  }

  const [hasSoldPhotos, setHasSoldPhotos] = useState<boolean | null>(null);

  async function checkSoldPhotos() {
    if (!event) return false;
    // Use inner join to check ALL photos in event (bypasses 1000 row limit)
    const { count } = await supabase
      .from("photos")
      .select("id, order_items!inner(id)", { count: "exact", head: true })
      .eq("event_id", event.id);
    const hasSales = (count || 0) > 0;
    setHasSoldPhotos(hasSales);
    return hasSales;
  }

  async function handleDeleteEvent() {
    if (!event) return;

    // Check for sold photos before deleting
    const hasSales = await checkSoldPhotos();
    if (hasSales) return;

    setDeleting(true);

    // Fetch ALL photos (paginated to bypass 1000 limit)
    const allEventPhotos: { id: string; storage_path: string; watermark_path: string | null }[] = [];
    let delOffset = 0;
    while (true) {
      const { data: batch } = await supabase
        .from("photos")
        .select("id, storage_path, watermark_path")
        .eq("event_id", event.id)
        .range(delOffset, delOffset + 499);
      if (!batch || batch.length === 0) break;
      allEventPhotos.push(...batch);
      if (batch.length < 500) break;
      delOffset += 500;
    }

    if (allEventPhotos.length > 0) {
      const paths: string[] = [];
      for (const photo of allEventPhotos) {
        paths.push(photo.storage_path);
        if (photo.watermark_path) paths.push(photo.watermark_path);
      }

      for (const photo of allEventPhotos) {
        await supabase.from("face_embeddings").delete().eq("photo_id", photo.id);
        await supabase.from("photos").delete().eq("id", photo.id);
      }

      deletePhotoFiles(paths);
    }

    await supabase.from("events").delete().eq("id", event.id);
    router.push("/dashboard/eventos");
  }

  const [reprocessing, setReprocessing] = useState(false);
  const [reprocessStatus, setReprocessStatus] = useState("");

  async function handleReprocessAll() {
    setReprocessing(true);
    setReprocessStatus("Reprocessando fotos...");

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user || !event) {
        setReprocessStatus("Erro: usuario nao autenticado.");
        setReprocessing(false);
        return;
      }

      const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
      const API_KEY = process.env.NEXT_PUBLIC_API_KEY || "";

      // Fetch ALL photos for reprocessing (paginated to bypass 1000 limit)
      const allPhotos: Photo[] = [];
      let offset = 0;
      const batchSize = 500;
      while (true) {
        const { data: batch } = await supabase
          .from("photos")
          .select("*")
          .eq("event_id", event.id)
          .order("created_at", { ascending: false })
          .range(offset, offset + batchSize - 1);
        if (!batch || batch.length === 0) break;
        allPhotos.push(...batch);
        if (batch.length < batchSize) break;
        offset += batchSize;
      }

      let totalFaces = 0;
      let totalNumbers = 0;
      let successCount = 0;
      let errors = 0;
      for (let i = 0; i < allPhotos.length; i++) {
        const photo = allPhotos[i];
        const partial = [totalFaces > 0 && `${totalFaces} rosto(s)`, totalNumbers > 0 && `${totalNumbers} numero(s)`].filter(Boolean).join(", ");
        setReprocessStatus(`Reprocessando foto ${i + 1} de ${allPhotos.length}...${partial ? ` (${partial})` : ""}`);

        try {
          // Generate new watermark path with timestamp to bust CDN cache
          const basePath = photo.storage_path.replace(/\.[^.]+$/, "");
          const wmPath = `watermarks/${basePath}_${Date.now()}.jpg`;

          // Call /reprocess-photo: server downloads from S3, regenerates watermark + extracts embeddings
          const formData = new FormData();
          formData.append("storage_path", photo.storage_path);
          formData.append("watermark_path", wmPath);
          if (event) formData.append("search_type", event.search_type);

          const reprocessRes = await fetch(`${API_URL}/reprocess-photo`, {
            method: "POST",
            headers: { Authorization: `Bearer ${API_KEY}` },
            body: formData,
          });

          if (reprocessRes.ok) {
            const data = await reprocessRes.json();
            successCount++;

            // Delete old embeddings and insert new ones
            await supabase.from("face_embeddings").delete().eq("photo_id", photo.id);
            for (const face of data.embeddings) {
              const embedding = `[${face.embedding.join(",")}]`;
              await supabase.from("face_embeddings").insert({
                photo_id: photo.id,
                embedding,
              });
              totalFaces++;
            }

            // Insert detected numbers (OCR) — delete old first
            if (data.detected_numbers && data.detected_numbers.length > 0) {
              await supabase.from("photo_numbers").delete().eq("photo_id", photo.id);
              for (const num of data.detected_numbers) {
                await supabase.from("photo_numbers").insert({
                  photo_id: photo.id,
                  event_id: event!.id,
                  detected_number: num.number,
                  confidence: num.confidence,
                  bbox_x: num.bbox[0],
                  bbox_y: num.bbox[1],
                  bbox_w: num.bbox[2],
                  bbox_h: num.bbox[3],
                });
                totalNumbers++;
              }
            }

            // Always update watermark_path (new path busts CDN cache)
            await supabase.from("photos").update({ watermark_path: wmPath }).eq("id", photo.id);
          } else {
            const errBody = await reprocessRes.text().catch(() => "");
            console.error(`Reprocess failed for photo ${photo.id}: ${reprocessRes.status} ${errBody}`);
            errors++;
          }
        } catch (err) {
          console.error(`Reprocess exception for photo ${photo.id}:`, err);
          errors++;
        }
      }

      const errorMsg = errors > 0 ? ` (${errors} erro(s))` : "";
      const parts = [`${successCount} watermark(s) atualizadas`];
      if (totalFaces > 0) parts.push(`${totalFaces} rosto(s) detectado(s)`);
      if (totalNumbers > 0) parts.push(`${totalNumbers} numero(s) detectado(s)`);
      setReprocessStatus(`Concluido! ${parts.join(", ")}.${errorMsg}`);

      // Reload photos to reflect updated watermarks
      await reloadPhotosAndCounts();
    } catch (err) {
      console.error("Reprocess error:", err);
      setReprocessStatus("Erro ao reprocessar. Tente novamente.");
    } finally {
      setReprocessing(false);
    }
  }

  async function handlePhotoDownload(e: React.MouseEvent, photoId: string) {
    e.stopPropagation();
    e.preventDefault();
    try {
      const apiRes = await fetch(`/api/download?photo_id=${photoId}`);
      if (!apiRes.ok) throw new Error("Download failed");
      const { url, filename } = await apiRes.json();

      const response = await fetch(url);
      if (!response.ok) throw new Error("Download failed");
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch {
      alert("Erro no download. Tente novamente.");
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!event) return null;

  const isOwner = currentUserId === event.photographer_id;

  return (
    <div>
      <Link
        href="/dashboard/eventos"
        className="flex items-center gap-2 text-sm text-muted hover:text-foreground transition-colors mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        Voltar para eventos
      </Link>

      {/* Event header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-8">
        <div className="flex-1">
          {editingTitle ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") saveTitle(); if (e.key === "Escape") setEditingTitle(false); }}
                autoFocus
                className="bg-white/5 border border-border rounded-xl px-4 py-2 text-2xl font-bold focus:outline-none focus:border-primary transition-colors"
              />
              <button onClick={saveTitle} disabled={!titleInput.trim()} className="text-primary hover:text-primary-light p-1 disabled:opacity-50"><Check className="w-5 h-5" /></button>
              <button onClick={() => setEditingTitle(false)} className="text-muted hover:text-foreground p-1"><X className="w-5 h-5" /></button>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold">{event.title}</h1>
              {isOwner && (
                <button
                  onClick={() => { setTitleInput(event.title); setEditingTitle(true); }}
                  className="text-muted hover:text-primary transition-colors p-1"
                  title="Editar nome"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
              <div className="flex flex-wrap items-center gap-4 mt-2 text-sm text-muted">
                {(event.location || event.city) && (
                  <span className="flex items-center gap-1">
                    <MapPin className="w-4 h-4" />
                    {event.location}
                    {event.city && `, ${event.city}`}
                    {event.state && ` - ${event.state}`}
                  </span>
                )}
                {event.event_date && (
                  <span className="flex items-center gap-1">
                    <CalendarDays className="w-4 h-4" />
                    {new Date(event.event_date + "T00:00:00").toLocaleDateString("pt-BR")}
                    {event.event_date_end && ` a ${new Date(event.event_date_end + "T00:00:00").toLocaleDateString("pt-BR")}`}
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <ImageIcon className="w-4 h-4" />
                  {totalPhotos} fotos
                </span>
              </div>
              {event.description && (
                <p className="text-sm text-muted mt-3">{event.description}</p>
              )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isOwner && (
            <>
              <button
                onClick={() => { setHasSoldPhotos(null); checkSoldPhotos(); setShowDeleteConfirm(true); }}
                className="flex items-center gap-2 text-sm text-muted hover:text-red-400 hover:bg-red-400/10 px-4 py-2.5 rounded-xl transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                Excluir
              </button>
              <button
                onClick={startEditing}
                className="flex items-center gap-2 text-sm text-muted hover:text-primary hover:bg-primary/10 px-4 py-2.5 rounded-xl transition-colors"
              >
                <Pencil className="w-4 h-4" />
                Editar
              </button>
              <button
                onClick={() => coverInputRef.current?.click()}
                disabled={uploadingCover}
                className="flex items-center gap-2 text-sm text-muted hover:text-primary hover:bg-primary/10 px-4 py-2.5 rounded-xl transition-colors disabled:opacity-50"
              >
                {uploadingCover ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                {uploadingCover ? "Enviando..." : "Foto de capa"}
              </button>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUploadCover(file);
                  e.target.value = "";
                }}
              />
              {totalPhotos > 0 && (
                <button
                  onClick={handleReprocessAll}
                  disabled={reprocessing}
                  className="flex items-center gap-2 text-sm text-muted hover:text-primary hover:bg-primary/10 px-4 py-2.5 rounded-xl transition-colors disabled:opacity-50"
                >
                  <ScanFace className="w-4 h-4" />
                  {reprocessing ? "Processando..." : "Reprocessar fotos"}
                </button>
              )}
            </>
          )}
          <label className="flex items-center gap-2 bg-primary hover:bg-primary-dark text-white px-5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap">
          {uploading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <ImagePlus className="w-4 h-4" />
          )}
          {uploading ? "Processando..." : "Enviar fotos"}
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={handleFileSelect}
            className="hidden"
            disabled={uploading}
          />
        </label>
          <label className="flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white px-5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap">
            {uploadingVideo ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Film className="w-4 h-4" />
            )}
            {uploadingVideo ? "Enviando..." : "Enviar vídeos"}
            <input
              type="file"
              accept="video/mp4,video/quicktime,.mp4,.mov"
              multiple
              className="hidden"
              onChange={handleVideoSelect}
              disabled={uploadingVideo}
            />
          </label>
        </div>
      </div>

      {/* Edit modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center px-4">
          <div className="glass rounded-2xl p-8 max-w-md w-full space-y-4">
            <h3 className="text-lg font-bold flex items-center gap-2">
              <Pencil className="w-5 h-5 text-primary" />
              Editar evento
            </h3>
            <div>
              <label className="text-xs text-muted mb-1 block">Descricao (interna)</label>
              <textarea
                value={editForm.description}
                onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                placeholder="Descricao visivel apenas para voce"
                rows={2}
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary transition-colors resize-none"
              />
            </div>
            <div>
              <label className="text-xs text-muted mb-1 block">Local</label>
              <input
                type="text"
                value={editForm.location}
                onChange={(e) => setEditForm({ ...editForm, location: e.target.value })}
                placeholder="Ex: Praia de Copacabana"
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary transition-colors"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted mb-1 block">Estado</label>
                <select
                  value={editForm.state}
                  onChange={(e) => {
                    setEditForm({ ...editForm, state: e.target.value, city: "" });
                    fetchCities(e.target.value);
                  }}
                  className="w-full bg-white/5 border border-border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary transition-colors [color-scheme:dark]"
                >
                  <option value="">Selecione</option>
                  {BRAZILIAN_STATES.map((s) => (
                    <option key={s.uf} value={s.uf}>{s.uf} - {s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-muted mb-1 block">Cidade</label>
                <input
                  type="text"
                  list="cities-list"
                  value={editForm.city}
                  onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                  placeholder={editForm.state ? "Digite para buscar..." : "Selecione o estado"}
                  disabled={!editForm.state}
                  className="w-full bg-white/5 border border-border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary transition-colors disabled:opacity-50"
                />
                <datalist id="cities-list">
                  {cities.map((c) => <option key={c} value={c} />)}
                </datalist>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted mb-1 block">Data início</label>
                <input
                  type="date"
                  value={editForm.event_date}
                  onChange={(e) => setEditForm({ ...editForm, event_date: e.target.value })}
                  className="w-full bg-white/5 border border-border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary transition-colors [color-scheme:dark]"
                />
              </div>
              <div>
                <label className="text-xs text-muted mb-1 block">Data fim</label>
                <input
                  type="date"
                  value={editForm.event_date_end}
                  onChange={(e) => setEditForm({ ...editForm, event_date_end: e.target.value })}
                  className="w-full bg-white/5 border border-border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-primary transition-colors [color-scheme:dark]"
                />
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => setEditing(false)}
                className="flex-1 glass hover:bg-white/10 py-3 rounded-xl text-sm font-medium transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={saveEdit}
                disabled={savingEdit}
                className="flex-1 bg-primary hover:bg-primary-dark text-white py-3 rounded-xl text-sm font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {savingEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center px-4">
          <div className="glass rounded-2xl p-8 max-w-md w-full">
            <div className="w-12 h-12 rounded-xl bg-red-400/10 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-6 h-6 text-red-400" />
            </div>
            <h3 className="text-lg font-bold text-center mb-2">
              Excluir evento?
            </h3>
            {hasSoldPhotos ? (
              <>
                <p className="text-sm text-muted text-center mb-6">
                  Este evento possui <strong className="text-yellow-400">fotos vendidas</strong> e nao pode ser excluido.
                  Os clientes precisam ter acesso ao download e os registros financeiros devem ser preservados.
                  <br /><br />
                  Voce pode <strong className="text-foreground">inativar</strong> o evento para que ele nao apareca mais nas buscas.
                </p>
                <button
                  onClick={() => setShowDeleteConfirm(false)}
                  className="w-full glass hover:bg-white/10 py-3 rounded-xl text-sm font-medium transition-colors"
                >
                  Entendi
                </button>
              </>
            ) : (
              <>
                <p className="text-sm text-muted text-center mb-6">
                  Tem certeza que deseja excluir <strong className="text-foreground">{event.title}</strong>?
                  Todas as <strong className="text-foreground">{totalPhotos} fotos</strong> serao
                  removidas permanentemente. Essa acao nao pode ser desfeita.
                </p>
                <div className="flex gap-3">
                  <button
                    onClick={() => setShowDeleteConfirm(false)}
                    disabled={deleting}
                    className="flex-1 glass hover:bg-white/10 py-3 rounded-xl text-sm font-medium transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleDeleteEvent}
                    disabled={deleting}
                    className="flex-1 bg-red-500 hover:bg-red-600 text-white py-3 rounded-xl text-sm font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {deleting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Excluindo...
                      </>
                    ) : (
                      "Sim, excluir tudo"
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Delete photo confirmation modal */}
      {photoToDelete && (
        <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-sm flex items-center justify-center px-4">
          <div className="glass rounded-2xl p-8 max-w-sm w-full">
            <div className="w-12 h-12 rounded-xl bg-red-400/10 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-6 h-6 text-red-400" />
            </div>
            <h3 className="text-lg font-bold text-center mb-2">
              Excluir foto?
            </h3>
            <p className="text-sm text-muted text-center mb-6">
              Essa ação não pode ser desfeita. A foto será removida permanentemente do evento.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setPhotoToDelete(null)}
                disabled={deletingPhoto}
                className="flex-1 glass hover:bg-white/10 py-3 rounded-xl text-sm font-medium transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={confirmDeletePhoto}
                disabled={deletingPhoto}
                className="flex-1 bg-red-500 hover:bg-red-600 text-white py-3 rounded-xl text-sm font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {deletingPhoto ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Excluindo...
                  </>
                ) : (
                  "Sim, excluir"
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {coverToConfirm && (
        <div className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-sm flex items-center justify-center px-4">
          <div className="glass rounded-2xl p-8 max-w-sm w-full">
            <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
              <Star className="w-6 h-6 text-primary" />
            </div>
            <h3 className="text-lg font-bold text-center mb-2">
              Alterar capa do evento?
            </h3>
            <p className="text-sm text-muted text-center mb-6">
              Deseja confirmar a alteração da capa?
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setCoverToConfirm(null)}
                className="flex-1 glass hover:bg-white/10 py-3 rounded-xl text-sm font-medium transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={() => handleSetCover(coverToConfirm)}
                className="flex-1 bg-primary hover:bg-primary-dark text-white py-3 rounded-xl text-sm font-medium transition-colors"
              >
                Sim, alterar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Event status — owner only */}
      {isOwner && <div className="glass rounded-2xl p-5 mb-6">
        <div className="flex items-center gap-2 text-sm font-medium mb-3">
          <CalendarClock className="w-4 h-4 text-primary" />
          Status do evento
        </div>
        <div className="flex gap-2 mb-3">
          {(["active", "inactive", "scheduled"] as const).map((s) => {
            const labels = { active: "Ativo", inactive: "Inativo", scheduled: "Agendado" };
            const isActive = event.status === s;
            const colors = {
              active: isActive ? "bg-primary text-white" : "glass hover:bg-white/10 text-muted",
              inactive: isActive ? "bg-muted/30 text-foreground" : "glass hover:bg-white/10 text-muted",
              scheduled: isActive ? "bg-yellow-500/20 text-yellow-400 border-yellow-500/30" : "glass hover:bg-white/10 text-muted",
            };
            return (
              <button
                key={s}
                onClick={async () => {
                  const updates: Record<string, unknown> = { status: s };
                  if (s !== "scheduled") updates.scheduled_at = null;
                  await supabase.from("events").update(updates).eq("id", event.id);
                  setEvent({ ...event, status: s, scheduled_at: s !== "scheduled" ? null : event.scheduled_at });
                }}
                className={`flex-1 py-2.5 rounded-xl text-sm font-medium transition-colors border border-transparent ${colors[s]}`}
              >
                {labels[s]}
              </button>
            );
          })}
        </div>
        {event.status === "scheduled" && (
          <div className="flex items-center gap-2 mt-2">
            <input
              type="datetime-local"
              value={scheduledAt}
              onChange={async (e) => {
                setScheduledAt(e.target.value);
                if (e.target.value) {
                  const iso = new Date(e.target.value).toISOString();
                  await supabase.from("events").update({ scheduled_at: iso }).eq("id", event.id);
                  setEvent({ ...event, scheduled_at: iso });
                }
              }}
              className="flex-1 bg-surface border border-border rounded-lg px-3 py-2 text-sm focus:border-primary focus:outline-none transition-colors [color-scheme:dark]"
            />
          </div>
        )}
        <p className="text-xs text-muted mt-2">
          {event.status === "active" && "Evento visível para clientes no site."}
          {event.status === "inactive" && "Evento oculto. Clientes não conseguem ver."}
          {event.status === "scheduled" && "Evento visível no site, mas as fotos só serão liberadas na data definida."}
        </p>
      </div>}

      {/* Search Type — owner only */}
      {isOwner && <div className="glass rounded-2xl p-5 mb-6 space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <ScanFace className="w-4 h-4 text-primary" />
          Tipo de busca
        </div>
        <div className="flex gap-2">
          {([
            { value: "face" as const, label: "Facial", icon: ScanFace },
            { value: "number" as const, label: "Número", icon: Hash },
            { value: "both" as const, label: "Ambos", icon: null },
          ]).map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              onClick={async () => {
                await supabase.from("events").update({ search_type: value }).eq("id", event.id);
                setEvent({ ...event, search_type: value });
              }}
              className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium transition-colors border border-transparent ${
                event.search_type === value
                  ? "bg-primary text-white"
                  : "glass hover:bg-white/10 text-muted"
              }`}
            >
              {Icon && <Icon className="w-4 h-4" />}
              {label}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">
          {event.search_type === "face" && "Clientes encontram fotos por reconhecimento facial."}
          {event.search_type === "number" && <span className="text-red-400">Atenção: com esta opção, o reconhecimento facial estará desativado. Clientes encontrarão fotos apenas pelo número (ex: peito de corrida).</span>}
          {event.search_type === "both" && "Clientes podem buscar por rosto ou número."}
        </p>
      </div>}

      {/* Price per photo + Package — owner only */}
      {isOwner && <div className="glass rounded-2xl p-5 mb-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-medium">
          <DollarSign className="w-4 h-4 text-primary" />
          Precos
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2 text-sm text-muted">
            Preco por foto
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted">R$</span>
            <input
              type="text"
              value={priceInput}
              onChange={(e) => { setPriceInput(e.target.value); setPriceSaved(false); }}
              placeholder="15,00"
              className="w-24 bg-surface border border-border rounded-lg px-3 py-2 text-sm focus:border-primary focus:outline-none transition-colors"
            />
            <button
              onClick={async () => {
                if (!event || priceSaved) return;
                setSavingPrice(true);
                const cents = Math.round(parseFloat(priceInput.replace(",", ".")) * 100);
                if (isNaN(cents) || cents <= 0) { setSavingPrice(false); return; }

                const packageCents = packagePriceInput
                  ? Math.round(parseFloat(packagePriceInput.replace(",", ".")) * 100)
                  : null;

                const videoCents = videoPriceInput
                  ? Math.round(parseFloat(videoPriceInput.replace(",", ".")) * 100)
                  : null;

                await supabase.from("events").update({
                  price_per_photo_cents: cents,
                  package_price_cents: packageCents,
                  video_price_cents: videoCents,
                }).eq("id", event.id);
                setEvent({ ...event, price_per_photo_cents: cents, package_price_cents: packageCents, video_price_cents: videoCents });
                setSavingPrice(false);
                setPriceSaved(true);
              }}
              disabled={savingPrice}
              className={`text-sm px-4 py-2 rounded-lg font-medium transition-all flex items-center gap-1.5 ${
                priceSaved
                  ? "bg-primary/15 text-primary border border-primary/30 cursor-default"
                  : "bg-primary hover:bg-primary-dark text-white disabled:opacity-50"
              }`}
            >
              {savingPrice ? "Salvando..." : priceSaved ? (
                <><Check className="w-3.5 h-3.5" />Salvo</>
              ) : "Salvar"}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2 text-sm text-muted">
            <Package className="w-3.5 h-3.5" />
            Pacote (todas as fotos)
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted">R$</span>
            <input
              type="text"
              value={packagePriceInput}
              onChange={(e) => { setPackagePriceInput(e.target.value); setPriceSaved(false); }}
              placeholder="Opcional"
              className="w-24 bg-surface border border-border rounded-lg px-3 py-2 text-sm focus:border-primary focus:outline-none transition-colors"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2 text-sm text-muted">
            <DollarSign className="w-3.5 h-3.5" />
            Preço por vídeo
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted">R$</span>
            <input
              type="text"
              inputMode="decimal"
              value={videoPriceInput}
              onChange={(e) => { setVideoPriceInput(e.target.value); setPriceSaved(false); }}
              placeholder="Opcional"
              className="w-24 bg-surface border border-border rounded-lg px-3 py-2 text-sm focus:border-primary focus:outline-none transition-colors"
            />
          </div>
        </div>

        <p className="text-xs text-muted">
          Voce recebe 93% (comissao da plataforma: 7%). O pacote permite ao cliente comprar todas as fotos reconhecidas por um preco unico.
        </p>
      </div>}

      {/* Collaborator financial info — visible only to collaborators */}
      {event.is_shared && !isOwner && (
        <div className="glass rounded-2xl p-5 mb-6 space-y-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <DollarSign className="w-4 h-4 text-primary" />
            Suas condicoes neste evento
          </div>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted">Preco por foto</span>
              <span>{(event.price_per_photo_cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Taxa plataforma</span>
              <span className="text-red-400">-7%</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Comissao do anfitriao</span>
              <span className="text-red-400">-{event.collaborator_commission_pct}%</span>
            </div>
            <div className="border-t border-border pt-2 flex justify-between font-medium">
              <span>Voce recebe por foto</span>
              <span className="text-primary">
                {(Math.round(event.price_per_photo_cents * (93 - event.collaborator_commission_pct) / 100) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
              </span>
            </div>
          </div>
          <p className="text-xs text-muted">
            Repasses semanais via Pix (toda sexta-feira, mínimo R$10,00).
          </p>
        </div>
      )}

      {/* Shared event: Collaborators section — owner only */}
      {event.is_shared && isOwner && (
        <div className="glass rounded-2xl p-5 mb-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Users className="w-4 h-4 text-primary" />
            Colaboradores
          </div>

          {/* Invite link */}
          <div className="space-y-2">
            <label className="text-xs text-muted">Link de convite para fotografos</label>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={event.invite_code ? `${typeof window !== "undefined" ? window.location.origin : "https://www.fotonatrip.com.br"}/convite/${event.invite_code}` : ""}
                className="flex-1 bg-yellow-400/5 border border-yellow-400/20 rounded-lg px-3 py-2 text-sm text-muted focus:outline-none select-all"
                onClick={(e) => (e.target as HTMLInputElement).select()}
              />
              <button
                onClick={() => {
                  if (!event.invite_code) return;
                  const url = `${window.location.origin}/convite/${event.invite_code}`;
                  navigator.clipboard.writeText(url);
                  setInviteCopied(true);
                  setTimeout(() => setInviteCopied(false), 2000);
                }}
                className="flex items-center gap-1.5 text-sm bg-yellow-400/15 hover:bg-yellow-400/25 text-yellow-400 px-4 py-2 rounded-lg transition-colors whitespace-nowrap"
              >
                {inviteCopied ? (<><Check className="w-4 h-4" />Copiado!</>) : (<><Users className="w-4 h-4" />Copiar convite</>)}
              </button>
              <button
                onClick={async () => {
                  if (!confirm("Regenerar o link? O link anterior sera invalidado.")) return;
                  setRegeneratingLink(true);
                  const { data } = await supabase
                    .from("events")
                    .update({ invite_code: crypto.randomUUID() })
                    .eq("id", event.id)
                    .select("invite_code")
                    .single();
                  if (data) {
                    setEvent({ ...event, invite_code: data.invite_code });
                  }
                  setRegeneratingLink(false);
                }}
                disabled={regeneratingLink}
                className="flex items-center gap-1.5 text-sm bg-white/10 hover:bg-white/15 px-3 py-2 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                title="Regenerar link de convite"
              >
                <RefreshCw className={`w-4 h-4 ${regeneratingLink ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>

          {/* Commission editor */}
          <div className="space-y-2">
            <label className="text-xs text-muted">Comissao do anfitriao</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={50}
                value={commissionInput}
                onChange={(e) => { setCommissionInput(e.target.value); setCommissionSaved(false); }}
                className="w-20 bg-surface border border-border rounded-lg px-3 py-2 text-sm focus:border-primary focus:outline-none transition-colors"
              />
              <span className="text-sm text-muted">%</span>
              <button
                onClick={async () => {
                  const pct = parseInt(commissionInput);
                  if (isNaN(pct) || pct < 1 || pct > 50) return;
                  setSavingCommission(true);
                  await supabase.from("events").update({ collaborator_commission_pct: pct }).eq("id", event.id);
                  setEvent({ ...event, collaborator_commission_pct: pct });
                  setSavingCommission(false);
                  setCommissionSaved(true);
                }}
                disabled={savingCommission || commissionSaved}
                className={`text-sm px-4 py-2 rounded-lg font-medium transition-all flex items-center gap-1.5 ${
                  commissionSaved
                    ? "bg-primary/15 text-primary border border-primary/30 cursor-default"
                    : "bg-primary hover:bg-primary-dark text-white disabled:opacity-50"
                }`}
              >
                {savingCommission ? "Salvando..." : commissionSaved ? (
                  <><Check className="w-3.5 h-3.5" />Salvo</>
                ) : "Salvar"}
              </button>
            </div>
            <p className="text-xs text-yellow-400/80 bg-yellow-400/10 rounded-lg px-3 py-2 flex items-start gap-2">
              <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
              A nova comissao se aplica apenas a vendas futuras. Vendas ja realizadas mantem a comissao vigente no momento da compra.
            </p>
          </div>

          {/* Collaborators list */}
          {collaborators.length > 0 ? (
            <div className="space-y-2">
              <label className="text-xs text-muted">Fotografos participantes ({collaborators.length})</label>
              <div className="space-y-1">
                {collaborators.map((c) => (
                  <div key={c.id} className="flex items-center justify-between bg-white/5 rounded-lg px-3 py-2">
                    <div>
                      <p className="text-sm">{c.name || "Fotógrafo"}</p>
                      <p className="text-xs text-muted">
                        Entrou em {new Date(c.accepted_at).toLocaleDateString("pt-BR")}
                      </p>
                    </div>
                    <button
                      onClick={async () => {
                        if (!confirm(`Remover ${c.name || "este fotografo"} do evento? As fotos dele nao serao deletadas, mas ele nao podera mais enviar novas fotos.`)) return;
                        await supabase.from("event_collaborators").delete().eq("id", c.id);
                        setCollaborators((prev) => prev.filter((x) => x.id !== c.id));
                      }}
                      className="text-muted hover:text-red-400 transition-colors p-1"
                      title="Remover colaborador"
                    >
                      <UserMinus className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted">
              Nenhum colaborador ainda. Compartilhe o link de convite com outros fotografos.
            </p>
          )}
        </div>
      )}

      {/* Share link & QR Code */}
      <div className="glass rounded-2xl p-5 mb-6">
        <div className="flex items-center gap-2 text-sm font-medium mb-1">
          <Link2 className="w-4 h-4 text-primary" />
          Compartilhar evento
        </div>
        <p className="text-xs text-muted mb-3">Envie este link para seus clientes encontrarem as fotos.</p>
        <div className="flex items-center gap-2">
          <input
            readOnly
            value={`${typeof window !== "undefined" ? window.location.origin : "https://fotonatrip.com.br"}/eventos/${event.id}`}
            className="flex-1 bg-surface border border-border rounded-lg px-3 py-2 text-sm text-muted focus:outline-none select-all"
            onClick={(e) => (e.target as HTMLInputElement).select()}
          />
          <button
            onClick={() => {
              const url = `${window.location.origin}/eventos/${event.id}`;
              navigator.clipboard.writeText(url);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="flex items-center gap-1.5 text-sm bg-primary/15 hover:bg-primary/25 text-primary px-4 py-2 rounded-lg transition-colors whitespace-nowrap"
          >
            {copied ? (<><Check className="w-4 h-4" />Copiado!</>) : (<><Link2 className="w-4 h-4" />Copiar link</>)}
          </button>
          <button
            onClick={() => setShowQR(!showQR)}
            className={`flex items-center gap-1.5 text-sm px-4 py-2 rounded-lg transition-colors whitespace-nowrap ${showQR ? "bg-primary/10 text-primary" : "bg-white/10 hover:bg-white/15"}`}
          >
            <QrCode className="w-4 h-4" />
            QR Code
          </button>
        </div>
        {showQR && (
          <div className="mt-4 flex flex-col items-center gap-3">
            <div className="bg-white p-4 rounded-xl">
              <QRCodeCanvas
                value={`${typeof window !== "undefined" ? window.location.origin : "https://fotonatrip.com.br"}/eventos/${event.id}`}
                size={200}
                level="H"
                includeMargin={false}
              />
            </div>
            <button
              onClick={async () => {
                const canvas = document.querySelector(".glass canvas") as HTMLCanvasElement;
                if (!canvas) return;

                // Create new canvas with white margin
                const margin = 48;
                const padded = document.createElement("canvas");
                padded.width = canvas.width + margin * 2;
                padded.height = canvas.height + margin * 2;
                const ctx = padded.getContext("2d");
                if (!ctx) return;
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(0, 0, padded.width, padded.height);
                ctx.drawImage(canvas, margin, margin);

                const fileName = `qrcode-${event.title.toLowerCase().replace(/\s+/g, "-")}.png`;

                // iOS Safari: link.click() doesn't trigger download — use Share API
                const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
                if (isIOS && navigator.share) {
                  try {
                    const blob = await new Promise<Blob>((resolve) =>
                      padded.toBlob((b) => resolve(b!), "image/png")
                    );
                    const file = new File([blob], fileName, { type: "image/png" });
                    await navigator.share({ files: [file] });
                    return;
                  } catch {
                    // User cancelled share — do nothing
                    return;
                  }
                }

                const link = document.createElement("a");
                link.download = fileName;
                link.href = padded.toDataURL("image/png");
                link.click();
              }}
              className="flex items-center gap-1.5 text-sm text-primary hover:text-primary-light transition-colors"
            >
              <Download className="w-4 h-4" />
              Baixar QR Code
            </button>
            <p className="text-xs text-muted text-center">
              Imprima ou compartilhe o QR Code para seus clientes acessarem o evento.
            </p>
          </div>
        )}
      </div>

      {/* Sold photos button */}
      <div className="mb-6">
        <Link
          href={`/dashboard/vendas/fotos?evento=${event.id}`}
          className="inline-block bg-primary hover:bg-primary-dark text-white px-6 py-2.5 rounded-xl text-sm font-medium transition-colors"
        >
          Ver fotos vendidas
        </Link>
      </div>

      {/* Tab switcher: Fotos / Vídeos (stacked) */}
      <div className="flex flex-col gap-2 mb-6">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab("photos")}
            className={`flex items-center gap-2 text-sm px-5 py-2.5 rounded-xl font-medium transition-colors ${
              activeTab === "photos"
                ? "bg-primary text-white"
                : "glass hover:bg-white/10 text-muted"
            }`}
          >
            <ImageIcon className="w-4 h-4" />
            Fotos
            <span className={`text-xs px-1.5 py-0.5 rounded-full ${activeTab === "photos" ? "bg-white/20" : "bg-white/5"}`}>
              {totalPhotos}
            </span>
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => { setActiveTab("videos"); loadVideos(); }}
            className={`flex items-center gap-2 text-sm px-5 py-2.5 rounded-xl font-medium transition-colors ${
              activeTab === "videos"
                ? "bg-primary text-white"
                : "glass hover:bg-white/10 text-muted"
            }`}
          >
            <Film className="w-4 h-4" />
            Vídeos
            <span className={`text-xs px-1.5 py-0.5 rounded-full ${activeTab === "videos" ? "bg-white/20" : "bg-white/5"}`}>
              {totalVideos}
            </span>
          </button>
        </div>
      </div>

      {activeTab === "photos" && (<>
      {/* Upload progress bar */}
      {uploading && (
        <div ref={uploadProgressRef} className="glass rounded-2xl p-5 mb-6">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-medium flex items-center gap-2">
              <ScanFace className="w-4 h-4 text-primary animate-pulse" />
              Processando {Math.min(uploadProgress.done + 1, uploadProgress.total)} de {uploadProgress.total}...
            </span>
            <span className="text-sm text-primary font-semibold">
              {uploadProgress.total > 0 ? Math.round((uploadProgress.done / uploadProgress.total) * 100) : 0}%
            </span>
          </div>
          <div className="w-full h-3 bg-white/5 rounded-full overflow-hidden">
            <div
              className="h-full bg-primary rounded-full transition-all duration-500 ease-out"
              style={{ width: `${uploadProgress.total > 0 ? (uploadProgress.done / uploadProgress.total) * 100 : 0}%` }}
            />
          </div>
          <div className="flex items-center justify-between mt-2">
            <p className="text-xs text-muted">
              Upload + watermark + deteccao facial por IA (servidor)
            </p>
            <button
              onClick={cancelUpload}
              className="text-xs text-red-400 hover:text-red-300 transition-colors"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
      {reprocessStatus && (
        <div className="glass rounded-xl p-4 mb-6 flex items-center gap-3">
          <ScanFace className={`w-5 h-5 text-primary ${reprocessing ? "animate-pulse" : ""}`} />
          <span className="text-sm text-muted">{reprocessStatus}</span>
        </div>
      )}

      {/* Photographer filter tabs for shared events */}
      {event.is_shared && totalPhotos > 0 && (() => {
        const pIds = [...new Set([event.photographer_id, ...collaborators.map(c => c.photographer_id)])];
        const withPhotos = pIds.filter(pid => (photographerCounts.get(pid) || 0) > 0);
        if (withPhotos.length <= 1) return null;
        return (
          <div className="flex items-center gap-2 mb-4 overflow-x-auto pb-1 scrollbar-hide">
            <button
              onClick={() => { setPhotoFilter("all"); setPage(0); fetchPhotosPage(0, "all"); }}
              className={`shrink-0 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                photoFilter === "all"
                  ? "bg-primary text-white"
                  : "bg-white/5 text-muted hover:text-white hover:bg-white/10"
              }`}
            >
              Todas ({totalPhotos})
            </button>
            {withPhotos.map((pid) => {
              const count = photographerCounts.get(pid) || 0;
              const name = photographerNames.get(pid) || "Fotógrafo";
              const isMe = pid === currentUserId;
              return (
                <button
                  key={pid}
                  onClick={() => { setPhotoFilter(pid); setPage(0); fetchPhotosPage(0, pid); }}
                  className={`shrink-0 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                    photoFilter === pid
                      ? "bg-primary text-white"
                      : "bg-white/5 text-muted hover:text-white hover:bg-white/10"
                  }`}
                >
                  {isMe ? "Minhas" : name} ({count})
                </button>
              );
            })}
          </div>
        );
      })()}

      {/* Photos grid */}
      {totalPhotos === 0 && photos.length === 0 ? (
        <div className="glass rounded-2xl text-center py-16">
          <ImageIcon className="w-12 h-12 text-muted/30 mx-auto mb-4" />
          <p className="text-muted mb-1">Nenhuma foto neste evento.</p>
          <p className="text-muted text-sm">
            Clique em &quot;Enviar fotos&quot; para comecar.
          </p>
        </div>
      ) : (
        <div className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 transition-opacity ${loadingPhotos ? "opacity-50 pointer-events-none" : ""}`}>
          {photos.map((photo) => {
            const url = getPhotoUrl(photo.storage_path);
            const isCover = event.cover_url === url;
            const isOwnPhoto = photo.photographer_id === currentUserId;
            const canDelete = isOwner || isOwnPhoto;

            return (
              <div
                key={photo.id}
                onClick={() => setPreviewPhoto(photo)}
                className={`group relative aspect-[3/4] rounded-xl overflow-hidden bg-surface-light border-2 transition-colors cursor-pointer ${
                  isCover ? "border-primary" : "border-border"
                }`}
              >
                <img src={url} alt="" className="w-full h-full object-cover" loading="lazy" />
                {isCover && (
                  <div className="absolute top-2 left-2 bg-primary rounded-full px-2.5 py-1 flex items-center gap-1">
                    <Star className="w-3 h-3 text-white fill-white" />
                    <span className="text-[10px] text-white font-medium">Capa</span>
                  </div>
                )}
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-all flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100">
                  <button
                    onClick={(e) => handlePhotoDownload(e, photo.id)}
                    className="p-2 bg-white/20 hover:bg-white/30 rounded-lg text-white transition-colors"
                    title="Baixar foto original"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  {isOwner && !isCover && (
                    <button
                      onClick={(e) => { e.stopPropagation(); setCoverToConfirm(photo.storage_path); }}
                      className="p-2 bg-primary/80 hover:bg-primary rounded-lg text-white transition-colors"
                      title="Definir como capa"
                    >
                      <Star className="w-4 h-4" />
                    </button>
                  )}
                  {canDelete && (
                    <button
                      onClick={(e) => { e.stopPropagation(); setPhotoToDelete(photo.id); }}
                      className="p-2 bg-red-500/80 hover:bg-red-500 rounded-lg text-white transition-colors"
                      title="Excluir foto"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {photo.status === "processing" && (
                  <div className="absolute top-2 right-2 bg-black/60 rounded-full px-2 py-1 flex items-center gap-1">
                    <ScanFace className="w-3 h-3 text-primary animate-pulse" />
                    <span className="text-[10px] text-white">Detectando</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {(() => {
        const currentFilterTotal = photoFilter === "all"
          ? totalPhotos
          : (photographerCounts.get(photoFilter) || 0);
        const totalPages = Math.ceil(currentFilterTotal / PHOTOS_PER_PAGE);
        if (totalPages <= 1) return null;
        return (
          <div className="flex items-center justify-center gap-4 mt-8 mb-4">
            <button
              onClick={() => { setPage(page - 1); fetchPhotosPage(page - 1, photoFilter); }}
              disabled={page === 0 || loadingPhotos}
              className="flex items-center gap-1.5 text-sm text-muted hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              Anterior
            </button>
            <span className="text-sm text-muted">
              Página {page + 1} de {totalPages}
            </span>
            <button
              onClick={() => { setPage(page + 1); fetchPhotosPage(page + 1, photoFilter); }}
              disabled={page >= totalPages - 1 || loadingPhotos}
              className="flex items-center gap-1.5 text-sm text-muted hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              Próxima
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        );
      })()}
      </>)}

      {/* Video upload progress (visible in any tab) */}
      {uploadingVideo && (
        <div ref={videoUploadProgressRef} className="glass rounded-2xl p-5 mb-6">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-medium flex items-center gap-2">
              <Film className="w-4 h-4 text-primary animate-pulse" />
              {videoUploadTotal > 1
                ? `Enviando ${videoUploadDone + 1} de ${videoUploadTotal}...`
                : "Enviando vídeo..."}
            </span>
            <span className="text-sm text-primary font-semibold">{videoUploadProgress}%</span>
          </div>
          <div className="w-full h-3 bg-white/5 rounded-full overflow-hidden">
            <div
              className="h-full bg-primary rounded-full transition-all duration-300"
              style={{ width: `${videoUploadProgress}%` }}
            />
          </div>
          <div className="flex items-center justify-between mt-2">
            <p className="text-xs text-muted truncate max-w-[70%]">{videoUploadFile}</p>
            <p className="text-xs text-muted">Watermark processada em background</p>
          </div>
        </div>
      )}

      {activeTab === "videos" && (<>
      {!event.video_price_cents && (
        <p className="text-xs text-yellow-400 flex items-center gap-1 mt-4 mb-2">
          <AlertTriangle className="w-3.5 h-3.5" />
          Defina o preço dos vídeos nas configurações do evento.
        </p>
      )}

      {/* Videos grid */}
      {videos.length === 0 && !uploadingVideo ? (
        <div className="glass rounded-2xl text-center py-16">
          <Film className="w-12 h-12 text-muted/30 mx-auto mb-4" />
          <p className="text-muted mb-1">Nenhum vídeo neste evento.</p>
          <p className="text-muted text-sm">
            Clique em &quot;Enviar vídeo&quot; para começar.
          </p>
        </div>
      ) : videos.length > 0 ? (
        <div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {videos.map((video) => {
              const thumbUrl = video.thumbnail_path ? getPhotoUrl(video.thumbnail_path) : "";

              return (
                <div key={video.id} className="group glass rounded-2xl overflow-hidden">
                  <div className="aspect-video overflow-hidden relative bg-surface-light">
                    {thumbUrl && (
                      <img
                        src={thumbUrl}
                        alt=""
                        className="w-full h-full object-cover object-top"
                        loading="lazy"
                      />
                    )}
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-10 h-10 rounded-full bg-black/50 flex items-center justify-center">
                        <Film className="w-5 h-5 text-white" />
                      </div>
                    </div>
                    {video.duration_ms && (
                      <span className="absolute bottom-2 right-2 bg-black/70 text-white text-[10px] px-1.5 py-0.5 rounded">
                        {formatDuration(video.duration_ms)}
                      </span>
                    )}
                    {video.status === "processing" && (
                      <span className="absolute top-2 left-2 bg-yellow-500/80 text-white text-[10px] px-2 py-0.5 rounded flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Processando...
                      </span>
                    )}
                    {video.status === "failed" && (
                      <span className="absolute top-2 left-2 bg-red-500/80 text-white text-[10px] px-2 py-0.5 rounded">
                        Falhou
                      </span>
                    )}
                  </div>
                  <div className="p-3 flex items-center justify-between">
                    <span className="text-xs text-muted truncate max-w-[60%]">
                      {video.original_filename || "Video"}
                    </span>
                    <button
                      onClick={() => handleDeleteVideo(video)}
                      className="text-red-400 hover:text-red-300 transition-colors p-1"
                      title="Excluir vídeo"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Video pagination */}
          {totalVideos > VIDEOS_PER_PAGE && (
            <div className="flex justify-center items-center gap-4 mt-8">
              <button
                onClick={() => setVideoPage(Math.max(0, videoPage - 1))}
                disabled={videoPage === 0}
                className="glass px-4 py-2 rounded-xl text-sm disabled:opacity-30"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm text-muted">
                {videoPage + 1} / {Math.ceil(totalVideos / VIDEOS_PER_PAGE)}
              </span>
              <button
                onClick={() => setVideoPage(videoPage + 1)}
                disabled={(videoPage + 1) * VIDEOS_PER_PAGE >= totalVideos}
                className="glass px-4 py-2 rounded-xl text-sm disabled:opacity-30"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      ) : null}
      </>)}

      {/* Photo preview lightbox */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex items-center justify-center"
          onClick={() => setPreviewPhoto(null)}
        >
          <div className="relative max-w-5xl max-h-[90vh] mx-4" onClick={(e) => e.stopPropagation()}>
            <div className="relative">
              <button onClick={() => setPreviewPhoto(null)} className="absolute top-2 right-2 z-10 w-8 h-8 rounded-full bg-black/60 hover:bg-black/80 flex items-center justify-center text-white/70 hover:text-white transition-colors">
                <X className="w-5 h-5" />
              </button>
              <img
                src={getPhotoUrl(previewPhoto.storage_path)}
                alt=""
                className="max-h-[75vh] w-auto rounded-xl"
              />
            </div>

            <div className="mt-3">
              <div className="mb-2">
                <p className="text-white/70 text-sm">foto por {photographerNames.get(previewPhoto.photographer_id) || "Fotógrafo"}</p>
                <p className="text-white/40 text-xs">{previewPhoto.original_filename}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={(e) => handlePhotoDownload(e, previewPhoto.id)}
                  className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white px-4 py-2 rounded-lg text-sm transition-colors"
                >
                  <Download className="w-4 h-4" />
                  Baixar
                </button>
                {isOwner && (
                  <button
                    onClick={() => setCoverToConfirm(previewPhoto.storage_path)}
                    className="flex items-center gap-1.5 bg-primary/80 hover:bg-primary text-white px-4 py-2 rounded-lg text-sm transition-colors"
                  >
                    <Star className="w-4 h-4" />
                    Definir como capa
                  </button>
                )}
                {(isOwner || previewPhoto.photographer_id === currentUserId) ? (
                  <button
                    onClick={() => setPhotoToDelete(previewPhoto.id)}
                    className="flex items-center gap-1.5 bg-red-500/80 hover:bg-red-500 text-white px-4 py-2 rounded-lg text-sm transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                    Excluir
                  </button>
                ) : (
                  <span className="text-xs text-white/40 italic">
                    Voce so pode excluir fotos enviadas por voce
                  </span>
                )}
              </div>
            </div>

            {photos.findIndex((p) => p.id === previewPhoto.id) > 0 && (
              <button
                onClick={() => {
                  const idx = photos.findIndex((p) => p.id === previewPhoto.id);
                  setPreviewPhoto(photos[idx - 1]);
                }}
                className="absolute left-[-60px] top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            {photos.findIndex((p) => p.id === previewPhoto.id) < photos.length - 1 && (
              <button
                onClick={() => {
                  const idx = photos.findIndex((p) => p.id === previewPhoto.id);
                  setPreviewPhoto(photos[idx + 1]);
                }}
                className="absolute right-[-60px] top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Duplicate files modal */}
      {showDupModal && (() => {
        const dupCount = duplicatePhotos.length;
        const newCount = pendingUploadFiles.length - dupCount;
        return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-surface border border-border rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-yellow-500/10 flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-5 h-5 text-yellow-500" />
              </div>
              <div>
                <h3 className="font-semibold">Fotos duplicadas encontradas</h3>
                <p className="text-sm text-muted">
                  {dupCount} de {pendingUploadFiles.length} fotos já existem neste evento
                  {newCount > 0 && ` (${newCount} ${newCount === 1 ? "é nova" : "são novas"})`}
                </p>
              </div>
            </div>

            <div className="bg-white/5 rounded-xl p-3 mb-5 max-h-40 overflow-y-auto">
              {duplicatePhotos.map((d, i) => (
                <p key={i} className="text-sm text-muted truncate py-0.5">
                  {d.filename}
                </p>
              ))}
            </div>

            <div className="flex flex-col gap-2">
              {newCount > 0 && (
                <button
                  onClick={handleDupSkip}
                  className="w-full bg-primary hover:bg-primary-dark text-white py-2.5 rounded-xl text-sm font-medium transition-colors"
                >
                  Enviar apenas as {newCount} foto{newCount !== 1 && "s"} nova{newCount !== 1 && "s"}
                </button>
              )}
              <button
                onClick={handleDupReplace}
                className="w-full bg-white/5 hover:bg-white/10 text-white py-2.5 rounded-xl text-sm font-medium transition-colors"
              >
                Substituir as {dupCount} duplicada{dupCount !== 1 && "s"} e enviar tudo
              </button>
              <button
                onClick={handleDupCancel}
                className="w-full text-muted hover:text-white py-2 text-sm transition-colors"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
}
