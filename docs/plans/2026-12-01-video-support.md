# Video Support Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Allow photographers to upload videos to events, clients to preview (watermarked 720p) and purchase them, and download originals with a progress bar.

**Architecture:** Separate `videos` table (not extending `photos`). Videos are uploaded via FastAPI, thumbnail extracted synchronously, watermark processed asynchronously via Celery+Redis worker. Cart and checkout extended with `is_video` flag. No facial recognition on videos.

**Tech Stack:** FFmpeg (watermark + thumbnail), Celery + Redis (async processing), Supabase REST API (worker DB updates), HTML5 `<video>` (gallery player)

---

## Phase 1: Database

### Task 1: Migration — videos table, events columns, order_items changes

**Files:**
- Create: `supabase/migrations/029_video_support.sql`

**Step 1: Write the migration**

```sql
-- ============================================================
-- 029_video_support.sql — Video support
-- ============================================================

-- 1. Videos table
CREATE TABLE public.videos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  photographer_id UUID NOT NULL,
  storage_path TEXT NOT NULL,
  watermark_path TEXT,
  thumbnail_path TEXT,
  original_filename TEXT,
  file_size BIGINT,
  duration_ms INT,
  price_cents INT NOT NULL DEFAULT 1500,
  status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'ready', 'failed')),
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Events: video price + video count
ALTER TABLE events ADD COLUMN IF NOT EXISTS video_price_cents INT DEFAULT NULL;
ALTER TABLE events ADD COLUMN IF NOT EXISTS video_count INT NOT NULL DEFAULT 0;

-- 3. Auto-update video count
CREATE OR REPLACE FUNCTION update_event_video_count() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE events SET video_count = video_count + 1 WHERE id = NEW.event_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE events SET video_count = video_count - 1 WHERE id = OLD.event_id;
    RETURN OLD;
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_event_video_count_trigger
  AFTER INSERT OR DELETE ON videos
  FOR EACH ROW EXECUTE FUNCTION update_event_video_count();

-- 4. Set video price from event on insert
CREATE OR REPLACE FUNCTION set_video_price_from_event() RETURNS trigger AS $$
BEGIN
  SELECT COALESCE(video_price_cents, price_per_photo_cents)
    INTO NEW.price_cents
    FROM events WHERE id = NEW.event_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER set_video_price_trigger
  BEFORE INSERT ON videos
  FOR EACH ROW EXECUTE FUNCTION set_video_price_from_event();

-- 5. Sync video prices when event video_price_cents changes
CREATE OR REPLACE FUNCTION sync_event_video_prices() RETURNS trigger AS $$
BEGIN
  IF NEW.video_price_cents IS DISTINCT FROM OLD.video_price_cents AND NEW.video_price_cents IS NOT NULL THEN
    UPDATE videos SET price_cents = NEW.video_price_cents WHERE event_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sync_event_video_prices_trigger
  AFTER UPDATE ON events
  FOR EACH ROW EXECUTE FUNCTION sync_event_video_prices();

-- 6. Order items: allow video purchases
ALTER TABLE order_items ALTER COLUMN photo_id DROP NOT NULL;
ALTER TABLE order_items ADD COLUMN video_id UUID REFERENCES videos(id);
ALTER TABLE order_items ADD CONSTRAINT order_items_photo_or_video
  CHECK (
    (photo_id IS NOT NULL AND video_id IS NULL) OR
    (photo_id IS NULL AND video_id IS NOT NULL)
  );

-- 7. RLS for videos
ALTER TABLE videos ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view ready videos" ON videos
  FOR SELECT USING (status = 'ready');

CREATE POLICY "Photographers can view own processing videos" ON videos
  FOR SELECT USING (photographer_id = auth.uid());

CREATE POLICY "Photographers can insert own videos" ON videos
  FOR INSERT WITH CHECK (photographer_id = auth.uid());

CREATE POLICY "Photographers can update own videos" ON videos
  FOR UPDATE USING (photographer_id = auth.uid());

CREATE POLICY "Photographers can delete own videos" ON videos
  FOR DELETE USING (photographer_id = auth.uid());

CREATE POLICY "Event owner can delete event videos" ON videos
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM events WHERE id = videos.event_id AND photographer_id = auth.uid())
  );

-- 8. Indexes
CREATE INDEX videos_event_id_idx ON videos(event_id);
CREATE INDEX videos_photographer_id_idx ON videos(photographer_id);
CREATE INDEX videos_status_idx ON videos(status);
CREATE INDEX order_items_video_id_idx ON order_items(video_id) WHERE video_id IS NOT NULL;
```

**Step 2: Run migration on Supabase**

Run the SQL in the Supabase SQL Editor (Dashboard > SQL Editor > New Query).
Verify: check that `videos` table exists, `events` has `video_price_cents` and `video_count`, `order_items` has nullable `photo_id` + `video_id`.

**Step 3: Commit**

```bash
git add supabase/migrations/029_video_support.sql
git commit -m "feat: migration 029 — video support (videos table, order_items video_id)"
```

---

## Phase 2: Infrastructure — Redis + Celery on Droplet

### Task 2: Install Redis and Celery on the Droplet

**Server:** 157.245.86.67 (SSH as root)

**Step 1: Install Redis**

```bash
ssh root@157.245.86.67
apt update && apt install -y redis-server
systemctl enable redis-server
systemctl start redis-server
redis-cli ping  # Expect: PONG
```

**Step 2: Install Celery + dependencies**

```bash
cd /opt/fotonatrip
pip install celery[redis] redis requests
```

**Step 3: Create Celery worker config**

Create `/opt/fotonatrip/celery_app.py`:

```python
from celery import Celery

app = Celery(
    "fotonatrip",
    broker="redis://localhost:6379/0",
    backend="redis://localhost:6379/1",
)

app.conf.update(
    worker_concurrency=1,
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    task_time_limit=600,  # 10 min max per task
    task_soft_time_limit=540,  # warn at 9 min
)
```

**Step 4: Create Celery tasks file**

Create `/opt/fotonatrip/tasks.py`:

```python
import os
import subprocess
import uuid
import requests
import boto3
from celery_app import app

SUPABASE_URL = os.environ.get("SUPABASE_URL")
SUPABASE_SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_KEY")

S3_ENDPOINT = os.environ.get("S3_ENDPOINT")
S3_KEY = os.environ.get("S3_KEY")
S3_SECRET = os.environ.get("S3_SECRET")
S3_BUCKET = os.environ.get("S3_BUCKET")
S3_CDN_URL = os.environ.get("S3_CDN_URL")


def get_s3_client():
    session = boto3.session.Session()
    return session.client(
        "s3",
        region_name="nyc3",
        endpoint_url=S3_ENDPOINT,
        aws_access_key_id=S3_KEY,
        aws_secret_access_key=S3_SECRET,
    )


def update_video_status(storage_path, watermark_path=None, status="ready"):
    """Update video record in Supabase via REST API."""
    headers = {
        "apikey": SUPABASE_SERVICE_KEY,
        "Authorization": f"Bearer {SUPABASE_SERVICE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
    }
    body = {"status": status}
    if watermark_path:
        body["watermark_path"] = watermark_path
        body["processed_at"] = "now()"

    # Use storage_path as identifier (unique per video)
    url = f"{SUPABASE_URL}/rest/v1/videos?storage_path=eq.{storage_path}"
    resp = requests.patch(url, json=body, headers=headers)
    return resp.status_code


@app.task(bind=True, max_retries=2, default_retry_delay=30)
def process_video_watermark(self, original_s3_path, photographer_id, event_id):
    """Download original video, apply watermark at 720p, upload result."""
    s3 = get_s3_client()
    temp_original = f"/tmp/{uuid.uuid4()}.mp4"
    temp_watermarked = f"/tmp/{uuid.uuid4()}_wm.mp4"

    try:
        # Download original from S3
        s3.download_file(S3_BUCKET, original_s3_path, temp_original)

        # FFmpeg: watermark text overlay + scale to 720p + re-encode
        watermark_text = (
            "drawtext=text='FOTONATRIP':fontsize=h*0.065:fontcolor=white@0.67"
            ":x=(w-text_w)/2:y=(h-text_h)/2:font=Arial"
            ",drawtext=text='PREVIEW - COMPRE PARA DOWNLOAD ORIGINAL':fontsize=h*0.03"
            ":fontcolor=white@0.47:x=(w-text_w)/2:y=(h+text_h)/2+h*0.05:font=Arial"
        )
        cmd = [
            "ffmpeg", "-y", "-i", temp_original,
            "-vf", f"scale=-2:720,{watermark_text}",
            "-c:v", "libx264", "-preset", "medium", "-crf", "28",
            "-c:a", "aac", "-b:a", "128k",
            "-movflags", "+faststart",
            temp_watermarked,
        ]
        result = subprocess.run(cmd, capture_output=True, timeout=540)
        if result.returncode != 0:
            raise Exception(f"FFmpeg failed: {result.stderr.decode()[-500:]}")

        # Upload watermarked to S3
        timestamp = int(uuid.uuid1().time)
        wm_s3_path = f"watermarks/videos/{photographer_id}/{event_id}/{uuid.uuid4()}_{timestamp}.mp4"
        s3.upload_file(
            temp_watermarked, S3_BUCKET, wm_s3_path,
            ExtraArgs={"ContentType": "video/mp4", "ACL": "public-read"},
        )

        # Update DB
        update_video_status(original_s3_path, watermark_path=wm_s3_path, status="ready")

    except Exception as exc:
        update_video_status(original_s3_path, status="failed")
        raise self.retry(exc=exc)
    finally:
        for f in [temp_original, temp_watermarked]:
            if os.path.exists(f):
                os.remove(f)
```

**Step 5: Add Supabase env vars to the Droplet**

Edit `/opt/fotonatrip/.env` (or the systemd service env file) and add:

```
SUPABASE_URL=https://uakfyqxsnhbvxpaedhqr.supabase.co
SUPABASE_SERVICE_KEY=<service_role_key>
```

**Step 6: Create systemd service for Celery worker**

Create `/etc/systemd/system/fotonatrip-celery.service`:

```ini
[Unit]
Description=Fotonatrip Celery Worker
After=redis-server.service network.target

[Service]
Type=simple
User=root
WorkingDirectory=/opt/fotonatrip
EnvironmentFile=/opt/fotonatrip/.env
ExecStart=/usr/local/bin/celery -A celery_app worker --loglevel=info --concurrency=1
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable fotonatrip-celery
systemctl start fotonatrip-celery
systemctl status fotonatrip-celery  # Verify running
```

**Step 7: Install FFmpeg (if not already)**

```bash
ffmpeg -version || apt install -y ffmpeg
```

**Step 8: Verify**

```bash
redis-cli ping                          # PONG
systemctl is-active fotonatrip-celery   # active
celery -A celery_app inspect ping       # Should show worker
```

---

## Phase 3: FastAPI — Video Processing Endpoint

### Task 3: Add /process-video endpoint to FastAPI

**Server file:** `/opt/fotonatrip/main.py` (edit via SSH)

**Step 1: Add the endpoint**

Add to `main.py` (after the existing `/process-photo` endpoint):

```python
from tasks import process_video_watermark

ALLOWED_VIDEO_TYPES = {"video/mp4", "video/quicktime"}
MAX_VIDEO_DURATION = 300  # 5 minutes in seconds


def get_video_duration(path):
    """Get video duration in seconds using ffprobe."""
    result = subprocess.run(
        ["ffprobe", "-v", "quiet", "-show_entries", "format=duration",
         "-of", "default=noprint_wrappers=1:nokey=1", path],
        capture_output=True, text=True,
    )
    return float(result.stdout.strip())


def generate_thumbnail(video_path, output_path):
    """Extract a frame at 1 second as JPEG thumbnail."""
    subprocess.run(
        ["ffmpeg", "-y", "-i", video_path, "-ss", "1", "-vframes", "1",
         "-vf", "scale=640:-2", "-q:v", "5", output_path],
        capture_output=True, timeout=30,
    )


@app.post("/process-video")
async def process_video(
    file: UploadFile = File(...),
    photographer_id: str = Form(...),
    event_id: str = Form(...),
):
    # Validate type
    content_type = file.content_type or ""
    if content_type not in ALLOWED_VIDEO_TYPES:
        raise HTTPException(400, f"Formato não suportado: {content_type}. Aceitos: MP4, MOV")

    # Save to temp file
    ext = ".mp4" if "mp4" in content_type else ".mov"
    temp_path = f"/tmp/{uuid.uuid4()}{ext}"
    with open(temp_path, "wb") as f:
        content = await file.read()
        f.write(content)

    file_size = len(content)

    try:
        # Check duration
        duration = get_video_duration(temp_path)
        if duration > MAX_VIDEO_DURATION:
            raise HTTPException(400, f"Vídeo muito longo ({int(duration)}s). Máximo: {MAX_VIDEO_DURATION // 60} minutos")

        # Convert MOV to MP4 if needed
        if ext == ".mov":
            mp4_path = temp_path.replace(".mov", ".mp4")
            subprocess.run(
                ["ffmpeg", "-y", "-i", temp_path, "-c:v", "copy", "-c:a", "copy",
                 "-movflags", "+faststart", mp4_path],
                capture_output=True, timeout=120,
            )
            os.remove(temp_path)
            temp_path = mp4_path

        # Generate thumbnail (synchronous — fast, <1s)
        thumb_path = f"/tmp/{uuid.uuid4()}_thumb.jpg"
        generate_thumbnail(temp_path, thumb_path)

        # Upload original to S3
        video_uuid = str(uuid.uuid4())
        s3_original = f"{photographer_id}/{event_id}/{video_uuid}.mp4"
        s3.upload_file(
            temp_path, S3_BUCKET, s3_original,
            ExtraArgs={"ContentType": "video/mp4", "ACL": "public-read"},
        )

        # Upload thumbnail to S3
        s3_thumbnail = f"thumbnails/videos/{photographer_id}/{event_id}/{video_uuid}.jpg"
        s3.upload_file(
            thumb_path, S3_BUCKET, s3_thumbnail,
            ExtraArgs={"ContentType": "image/jpeg", "ACL": "public-read"},
        )

        # Dispatch async watermark processing via Celery
        process_video_watermark.delay(s3_original, photographer_id, event_id)

        return {
            "original_path": s3_original,
            "thumbnail_path": s3_thumbnail,
            "file_size": file_size,
            "duration_ms": int(duration * 1000),
        }

    finally:
        for f in [temp_path, thumb_path]:
            if os.path.exists(f):
                os.remove(f)
```

**Step 2: Restart FastAPI**

```bash
systemctl restart fotonatrip
systemctl status fotonatrip
```

**Step 3: Test endpoint**

```bash
curl -X POST https://api.fotonatrip.com.br/process-video \
  -H "Authorization: Bearer <API_KEY>" \
  -F "file=@test_video.mp4" \
  -F "photographer_id=test" \
  -F "event_id=test"
```

Expected: JSON with `original_path`, `thumbnail_path`, `file_size`, `duration_ms`.

---

## Phase 4: Frontend — Upload Infrastructure

### Task 4: Create video upload library

**Files:**
- Create: `src/lib/video.ts`

**Step 1: Create the library**

```typescript
const API_URL = process.env.NEXT_PUBLIC_API_URL;
const API_KEY = process.env.NEXT_PUBLIC_API_KEY;

export interface VideoProcessResult {
  original_path: string;
  thumbnail_path: string;
  file_size: number;
  duration_ms: number;
}

export async function uploadVideo(
  file: File,
  photographerId: string,
  eventId: string,
  signal?: AbortSignal,
  onProgress?: (percent: number) => void
): Promise<VideoProcessResult | null> {
  try {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("photographer_id", photographerId);
    formData.append("event_id", eventId);

    const xhr = new XMLHttpRequest();

    const result = await new Promise<VideoProcessResult | null>((resolve, reject) => {
      xhr.open("POST", `${API_URL}/process-video`);
      xhr.setRequestHeader("Authorization", `Bearer ${API_KEY}`);

      if (signal) {
        signal.addEventListener("abort", () => xhr.abort());
      }

      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(JSON.parse(xhr.responseText));
        } else {
          try {
            const err = JSON.parse(xhr.responseText);
            reject(new Error(err.detail || "Erro ao processar vídeo"));
          } catch {
            reject(new Error("Erro ao processar vídeo"));
          }
        }
      };

      xhr.onerror = () => reject(new Error("Erro de conexão"));
      xhr.onabort = () => resolve(null);
      xhr.send(formData);
    });

    return result;
  } catch (err: any) {
    if (err.name === "AbortError") return null;
    throw err;
  }
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

const MAX_VIDEO_SIZE_MB = 500;
const MAX_VIDEO_DURATION_S = 300;
const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/quicktime"];

export function validateVideoFile(file: File): string | null {
  if (!ALLOWED_VIDEO_TYPES.includes(file.type)) {
    return "Formato não suportado. Envie MP4 ou MOV.";
  }
  if (file.size > MAX_VIDEO_SIZE_MB * 1024 * 1024) {
    return `Vídeo muito grande (máx ${MAX_VIDEO_SIZE_MB}MB).`;
  }
  return null;
}
```

**Step 2: Commit**

```bash
git add src/lib/video.ts
git commit -m "feat: video upload library (uploadVideo, validateVideoFile, formatDuration)"
```

---

### Task 5: Add video price field to event creation

**Files:**
- Modify: `src/app/dashboard/eventos/novo/page.tsx`

**Step 1: Add video price state**

After the `packagePriceInput` state (line 35), add:

```typescript
const [videoPriceInput, setVideoPriceInput] = useState("");
```

**Step 2: Add validation and DB insert**

In `handleSubmit`, after the package price validation (after line 85), add:

```typescript
const videoCents = videoPriceInput
  ? Math.round(parseFloat(videoPriceInput.replace(",", ".")) * 100)
  : null;

if (videoCents !== null && (isNaN(videoCents) || videoCents <= 0)) {
  setError("Informe um preço válido para vídeos ou deixe em branco.");
  setLoading(false);
  return;
}
```

In the `supabase.from("events").insert({...})` call (around line 100), add the field:

```typescript
video_price_cents: videoCents,
```

**Step 3: Add video price input to the form**

After the package price input section in the JSX, add a similar block:

```tsx
{/* Video price */}
<div>
  <label className="block text-sm font-medium mb-2">
    <DollarSign className="w-4 h-4 inline mr-1" />
    Preço por vídeo (R$)
  </label>
  <input
    type="text"
    inputMode="decimal"
    value={videoPriceInput}
    onChange={(e) => setVideoPriceInput(e.target.value)}
    placeholder="Ex: 25,00 (deixe vazio se não for subir vídeos)"
    className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary"
  />
  <p className="text-xs text-muted mt-1">
    Preço único para todos os vídeos do evento. Deixe vazio se não for enviar vídeos.
  </p>
</div>
```

**Step 4: Also update the event edit form**

In `src/app/dashboard/eventos/[id]/page.tsx`, add the same video price field to the event editing section. The event editing form is in the same page. Add:
- State for `videoPriceInput` initialized from `event.video_price_cents`
- Input field in the edit form
- Include `video_price_cents` in the update call

**Step 5: Commit**

```bash
git add src/app/dashboard/eventos/novo/page.tsx src/app/dashboard/eventos/[id]/page.tsx
git commit -m "feat: video price field on event creation and edit forms"
```

---

### Task 6: Videos tab on dashboard event page

**Files:**
- Modify: `src/app/dashboard/eventos/[id]/page.tsx`

This is the largest task. The dashboard event management page needs a new "Vídeos" tab alongside the existing photo management UI.

**Step 1: Add imports and state**

Add to imports:
```typescript
import { uploadVideo, validateVideoFile, formatDuration, VideoProcessResult } from "@/lib/video";
import { Video, Film } from "lucide-react";
```

Add state variables (after existing photo states):
```typescript
// Video states
const [videos, setVideos] = useState<VideoItem[]>([]);
const [videoPage, setVideoPage] = useState(0);
const [totalVideos, setTotalVideos] = useState(0);
const [uploadingVideo, setUploadingVideo] = useState(false);
const [videoUploadProgress, setVideoUploadProgress] = useState(0);
const [videoUploadFile, setVideoUploadFile] = useState<string>("");
const [activeTab, setActiveTab] = useState<"photos" | "videos">("photos");
```

Add interface:
```typescript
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
```

**Step 2: Add video loading function**

```typescript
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
```

Call `loadVideos()` in useEffect alongside `loadPhotos()`, and when `videoPage` changes.

**Step 3: Add video upload handler**

```typescript
async function handleVideoSelect(e: React.ChangeEvent<HTMLInputElement>) {
  const files = e.target.files;
  if (!files || files.length === 0) return;

  const file = files[0]; // One video at a time
  e.target.value = ""; // Reset input

  const error = validateVideoFile(file);
  if (error) {
    alert(error);
    return;
  }

  setUploadingVideo(true);
  setVideoUploadProgress(0);
  setVideoUploadFile(file.name);

  try {
    const result = await uploadVideo(
      file,
      userId!,
      id as string,
      undefined,
      (pct) => setVideoUploadProgress(pct)
    );

    if (!result) return;

    // Insert video record into DB
    await supabase.from("videos").insert({
      event_id: id,
      photographer_id: userId,
      storage_path: result.original_path,
      thumbnail_path: result.thumbnail_path,
      original_filename: file.name,
      file_size: result.file_size,
      duration_ms: result.duration_ms,
      status: "processing", // Celery will update to 'ready'
    });

    await loadVideos();
  } catch (err: any) {
    alert(err.message || "Erro ao enviar vídeo");
  } finally {
    setUploadingVideo(false);
    setVideoUploadProgress(0);
    setVideoUploadFile("");
  }
}
```

**Step 4: Add video delete handler**

```typescript
async function handleDeleteVideo(video: VideoItem) {
  if (!confirm("Tem certeza que deseja excluir este vídeo?")) return;

  // Check if video was sold
  const { data: soldItems } = await supabase
    .from("order_items")
    .select("id, orders!inner(status)")
    .eq("video_id", video.id)
    .eq("orders.status", "paid")
    .limit(1);

  if (soldItems && soldItems.length > 0) {
    alert("Este vídeo já foi vendido e não pode ser excluído.");
    return;
  }

  // Delete files from S3
  const paths = [video.storage_path];
  if (video.watermark_path) paths.push(video.watermark_path);
  if (video.thumbnail_path) paths.push(video.thumbnail_path);
  await deletePhotoFiles(paths);

  // Delete from DB
  await supabase.from("videos").delete().eq("id", video.id);
  await loadVideos();
}
```

**Step 5: Add tab switcher and video grid UI**

Add tab buttons above the existing photo grid:

```tsx
{/* Tab switcher */}
<div className="flex items-center gap-2 mb-6">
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
      {event.photo_count}
    </span>
  </button>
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
      {event.video_count}
    </span>
  </button>
</div>
```

Wrap existing photo content in `{activeTab === "photos" && (...)}`.

Add video tab content:

```tsx
{activeTab === "videos" && (
  <div>
    {/* Upload button */}
    <div className="flex items-center gap-3 mb-6">
      <label className="flex items-center gap-2 bg-primary hover:bg-primary-dark text-white px-5 py-3 rounded-xl font-medium transition-colors cursor-pointer text-sm">
        {uploadingVideo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Film className="w-4 h-4" />}
        {uploadingVideo ? "Enviando..." : "Enviar vídeo"}
        <input
          type="file"
          accept="video/mp4,video/quicktime,.mp4,.mov"
          className="hidden"
          onChange={handleVideoSelect}
          disabled={uploadingVideo}
        />
      </label>
      {!event.video_price_cents && (
        <p className="text-xs text-yellow-400 flex items-center gap-1">
          <AlertTriangle className="w-3.5 h-3.5" />
          Defina o preço dos vídeos nas configurações do evento antes de enviar.
        </p>
      )}
    </div>

    {/* Upload progress */}
    {uploadingVideo && (
      <div className="glass rounded-2xl p-5 mb-6">
        <div className="flex justify-between text-sm mb-2">
          <span className="text-muted truncate max-w-[70%]">{videoUploadFile}</span>
          <span className="text-primary font-medium">{videoUploadProgress}%</span>
        </div>
        <div className="w-full h-3 bg-white/5 rounded-full overflow-hidden">
          <div
            className="h-full bg-primary rounded-full transition-all duration-300"
            style={{ width: `${videoUploadProgress}%` }}
          />
        </div>
        <p className="text-xs text-muted mt-2">
          Após o envio, a watermark será processada em background. O vídeo ficará disponível em alguns minutos.
        </p>
      </div>
    )}

    {/* Video grid */}
    {videos.length === 0 && !uploadingVideo ? (
      <div className="glass rounded-2xl p-10 text-center">
        <Film className="w-12 h-12 text-muted/30 mx-auto mb-4" />
        <p className="text-muted text-sm">Nenhum vídeo enviado ainda.</p>
      </div>
    ) : (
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
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                )}
                {/* Play icon overlay */}
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-10 h-10 rounded-full bg-black/50 flex items-center justify-center">
                    <Film className="w-5 h-5 text-white" />
                  </div>
                </div>
                {/* Duration badge */}
                {video.duration_ms && (
                  <span className="absolute bottom-2 right-2 bg-black/70 text-white text-[10px] px-1.5 py-0.5 rounded">
                    {formatDuration(video.duration_ms)}
                  </span>
                )}
                {/* Status badge */}
                {video.status === "processing" && (
                  <span className="absolute top-2 left-2 bg-yellow-500/80 text-white text-[10px] px-2 py-0.5 rounded flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Processando...
                  </span>
                )}
              </div>
              <div className="p-3 flex items-center justify-between">
                <span className="text-xs text-muted truncate max-w-[60%]">
                  {video.original_filename || "Vídeo"}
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
    )}

    {/* Pagination */}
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
)}
```

**Step 6: Verify build**

```bash
npm run build && npm run lint
```

**Step 7: Commit**

```bash
git add src/app/dashboard/eventos/[id]/page.tsx
git commit -m "feat: videos tab on dashboard event management (upload, grid, delete)"
```

---

## Phase 5: Frontend — Public Gallery

### Task 7: Videos section on public event gallery

**Files:**
- Modify: `src/app/eventos/[id]/page.tsx`

**Step 1: Add video state and loading**

Add imports:
```typescript
import { formatDuration } from "@/lib/video";
import { Film, Play } from "lucide-react";
```

Add interface:
```typescript
interface Video {
  id: string;
  watermark_path: string | null;
  thumbnail_path: string | null;
  price_cents: number;
  status: string;
  duration_ms: number | null;
  photographer_id?: string;
}
```

Add state:
```typescript
const [videos, setVideos] = useState<Video[]>([]);
const [totalVideos, setTotalVideos] = useState(0);
const [playingVideo, setPlayingVideo] = useState<Video | null>(null);
```

Add load function:
```typescript
async function loadVideos() {
  const { data, count } = await supabase
    .from("videos")
    .select("id, watermark_path, thumbnail_path, price_cents, status, duration_ms, photographer_id", { count: "exact" })
    .eq("event_id", id)
    .eq("status", "ready")
    .order("created_at", { ascending: false });

  setVideos(data || []);
  setTotalVideos(count || 0);
}
```

Call `loadVideos()` after `loadPhotos()` in the event loading effect.

**Step 2: Add videos section below the photos grid**

After the photos grid and pagination, add:

```tsx
{/* Videos section */}
{totalVideos > 0 && (
  <div className="mt-16">
    <h2 className="text-xl font-bold mb-6 flex items-center gap-2">
      <Film className="w-5 h-5 text-primary" />
      Vídeos
      <span className="text-sm font-normal text-muted">({totalVideos})</span>
    </h2>
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
      {videos.map((video) => {
        const thumbUrl = video.thumbnail_path ? getPhotoUrl(video.thumbnail_path) : "";
        const inCart = isInCart(video.id);

        return (
          <div
            key={video.id}
            className="group glass rounded-2xl overflow-hidden hover:-translate-y-1 transition-all"
          >
            <div
              className="aspect-video overflow-hidden relative cursor-pointer"
              onClick={() => setPlayingVideo(video)}
            >
              {thumbUrl && (
                <img
                  src={thumbUrl}
                  alt=""
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  loading="lazy"
                />
              )}
              <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/40 transition-colors">
                <div className="w-12 h-12 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center group-hover:scale-110 transition-transform">
                  <Play className="w-6 h-6 text-white ml-0.5" />
                </div>
              </div>
              {video.duration_ms && (
                <span className="absolute bottom-2 right-2 bg-black/70 text-white text-[10px] px-1.5 py-0.5 rounded">
                  {formatDuration(video.duration_ms)}
                </span>
              )}
            </div>
            <div className="p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">
                  {formatPrice(video.price_cents)}
                </span>
                {inCart ? (
                  <span className="flex items-center gap-1 text-[11px] text-primary bg-primary/10 px-2.5 py-1 rounded-full">
                    <Check className="w-3 h-3" />
                    No carrinho
                  </span>
                ) : (
                  <button
                    onClick={() => {
                      const photogName = (video.photographer_id && photographerNames.get(video.photographer_id))
                        || photographer?.business_name || photographer?.full_name || "";
                      addItem({
                        photo_id: video.id,
                        event_id: event!.id,
                        event_title: event!.title,
                        photographer_name: photogName,
                        photographer_id: video.photographer_id || event!.photographer_id,
                        price_cents: video.price_cents,
                        watermark_url: thumbUrl,
                        is_video: true,
                      });
                    }}
                    className="flex items-center gap-1 text-[11px] text-foreground bg-white/10 hover:bg-primary hover:text-white px-2.5 py-1 rounded-full transition-colors"
                  >
                    <ShoppingCart className="w-3 h-3" />
                    Adicionar
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  </div>
)}
```

**Step 3: Add video player modal**

After the lightbox modal (at the end of the JSX), add:

```tsx
{/* Video player modal */}
{playingVideo && (
  <div
    className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center"
    onClick={() => setPlayingVideo(null)}
  >
    <button
      onClick={() => setPlayingVideo(null)}
      className="absolute top-4 right-4 z-10 text-white/60 hover:text-white transition-colors"
    >
      <X className="w-8 h-8" />
    </button>
    <div
      className="w-full max-w-4xl mx-4"
      onClick={(e) => e.stopPropagation()}
    >
      <video
        src={playingVideo.watermark_path ? getPhotoUrl(playingVideo.watermark_path) : ""}
        poster={playingVideo.thumbnail_path ? getPhotoUrl(playingVideo.thumbnail_path) : ""}
        controls
        autoPlay
        className="w-full max-h-[80vh] rounded-xl"
      />
      <div className="flex items-center justify-between mt-4">
        <span className="text-white font-semibold">
          {formatPrice(playingVideo.price_cents)}
        </span>
        {!isInCart(playingVideo.id) && (
          <button
            onClick={() => {
              const photogName = (playingVideo.photographer_id && photographerNames.get(playingVideo.photographer_id))
                || photographer?.business_name || photographer?.full_name || "";
              addItem({
                photo_id: playingVideo.id,
                event_id: event!.id,
                event_title: event!.title,
                photographer_name: photogName,
                photographer_id: playingVideo.photographer_id || event!.photographer_id,
                price_cents: playingVideo.price_cents,
                watermark_url: playingVideo.thumbnail_path ? getPhotoUrl(playingVideo.thumbnail_path) : "",
                is_video: true,
              });
            }}
            className="flex items-center gap-2 bg-primary hover:bg-primary-dark text-white px-5 py-2.5 rounded-xl text-sm font-medium transition-colors"
          >
            <ShoppingCart className="w-4 h-4" />
            Adicionar ao carrinho
          </button>
        )}
      </div>
    </div>
  </div>
)}
```

**Step 4: Update event header to show video count**

In the event header stats, after the photos count, add:

```tsx
{totalVideos > 0 && (
  <span className="flex items-center gap-1.5">
    <Film className="w-4 h-4" />
    {totalVideos} {totalVideos === 1 ? "vídeo" : "vídeos"}
  </span>
)}
```

**Step 5: Commit**

```bash
git add src/app/eventos/[id]/page.tsx
git commit -m "feat: videos section on public event gallery with player modal"
```

---

## Phase 6: Cart & Checkout

### Task 8: Extend cart to support videos

**Files:**
- Modify: `src/lib/cart.tsx`

**Step 1: Add is_video to CartItem**

```typescript
export interface CartItem {
  photo_id: string;         // photo UUID or video UUID (unique key)
  event_id: string;
  event_title: string;
  photographer_name: string;
  photographer_id: string;
  price_cents: number;
  watermark_url: string;    // thumbnail URL for videos
  is_package?: boolean;
  package_photo_ids?: string[];
  package_photo_count?: number;
  is_video?: boolean;       // NEW
}
```

No other changes needed in cart.tsx — the cart logic is already generic enough (uses `photo_id` as unique key, doesn't care about content type).

**Step 2: Commit**

```bash
git add src/lib/cart.tsx
git commit -m "feat: add is_video flag to CartItem interface"
```

---

### Task 9: Update checkout to handle video items

**Files:**
- Modify: `src/app/api/checkout/route.ts`

**Step 1: Accept video_items in the request**

Update the body parsing (around line 14):

```typescript
const { items, packages, video_items, coupon_code } = body as {
  items?: { photo_id: string; event_id: string; photographer_id: string }[];
  packages?: { event_id: string; photo_ids: string[]; photographer_id: string }[];
  video_items?: { video_id: string; event_id: string; photographer_id: string }[];
  coupon_code?: string;
};

const hasItems = items && items.length > 0;
const hasPackages = packages && packages.length > 0;
const hasVideoItems = video_items && video_items.length > 0;

if (!hasItems && !hasPackages && !hasVideoItems) {
  return NextResponse.json({ error: "Carrinho vazio" }, { status: 400 });
}
```

**Step 2: Fetch video prices and add to total**

After fetching photos, add:

```typescript
// Fetch video prices
let videoRecords: { id: string; price_cents: number; event_id: string; photographer_id: string }[] = [];
if (hasVideoItems) {
  const videoIds = video_items!.map((v) => v.video_id);
  const { data: vids } = await supabase
    .from("videos")
    .select("id, price_cents, event_id, photographer_id")
    .in("id", videoIds)
    .eq("status", "ready");
  videoRecords = vids || [];

  // Add video prices to total
  totalCents += videoRecords.reduce((sum, v) => sum + v.price_cents, 0);

  // Add video items to MP items
  for (const vid of videoRecords) {
    const eventTitle = eventMap.get(vid.event_id) || "Evento";
    mpItems.push({
      id: vid.id,
      title: "Vídeo profissional - fotonatrip",
      description: `Vídeo digital sem marca d'água do evento "${eventTitle}". Entrega imediata via download após confirmação do pagamento.`,
      quantity: 1,
      unit_price: vid.price_cents / 100,
      currency_id: "BRL",
      category_id: "services",
    });
  }

  // Include video photographer IDs in the marketplace check
  const videoPhotographerIds = videoRecords.map((v) => v.photographer_id);
  for (const pid of videoPhotographerIds) {
    if (!photographerIds.includes(pid)) photographerIds.push(pid);
  }

  // Include video event IDs in the shared event check
  const videoEventIds = [...new Set(videoRecords.map((v) => v.event_id))];
  for (const eid of videoEventIds) {
    if (!eventIds.includes(eid)) eventIds.push(eid);
  }
}
```

**Note:** The `eventIds` and event fetching logic needs to run BEFORE the video section, so restructure to fetch events for all items (photos + videos) together. Move the event fetch earlier and include video event IDs.

**Step 3: Create order items for videos**

After the photo order items creation, add video order items:

```typescript
// Video order items
const videoOrderItems = videoRecords.map((vid) => ({
  order_id: order.id,
  video_id: vid.id,
  photo_id: null,
  photographer_id: vid.photographer_id,
  price_cents: vid.price_cents,
}));

// Combine and insert all order items
const allOrderItems = [...orderItems, ...videoOrderItems];
```

Use `allOrderItems` instead of `orderItems` in the insert call.

**Step 4: Update payout creation to handle video items**

The payout logic iterates over `insertedItems` and looks up photos. For video items (where `photo_id` is null), look up the video instead:

```typescript
for (const item of insertedItems) {
  const isVideoItem = item.video_id && !item.photo_id;
  const mediaRecord = isVideoItem
    ? videoRecords.find((v) => v.id === item.video_id)
    : photos.find((p) => p.id === item.photo_id);

  if (!mediaRecord) continue;
  // ... rest of payout logic uses mediaRecord.event_id, mediaRecord.photographer_id
}
```

**Step 5: Commit**

```bash
git add src/app/api/checkout/route.ts
git commit -m "feat: checkout supports video items (video_items array, order creation, payouts)"
```

---

### Task 10: Update process-payment to handle video items

**Files:**
- Modify: `src/app/api/process-payment/route.ts`

The process-payment route needs similar changes:
- Fetch inserted order_items including those with video_id
- Include video photographer IDs in marketplace check
- The marketplace decision already checks `photographerIds.length === 1 && !hasSharedEvent` — just ensure video photographer IDs are included

**Step 1: Update the order items query to include video_id**

The existing query fetches `order_items` with `photo_id` and joins `photos`. Add video support:

```typescript
const { data: orderItems } = await supabase
  .from("order_items")
  .select("id, photo_id, video_id, photographer_id, price_cents")
  .eq("order_id", orderId);
```

**Step 2: Include video photographer IDs in marketplace check**

```typescript
const photographerIds = [...new Set((orderItems || []).map((i) => i.photographer_id))];
```

This already works since both photo and video items have `photographer_id`.

**Step 3: Check shared events for video items too**

Fetch event IDs from both photos and videos:

```typescript
const photoIds = (orderItems || []).filter(i => i.photo_id).map(i => i.photo_id);
const videoIds = (orderItems || []).filter(i => i.video_id).map(i => i.video_id);

// Get event IDs from photos
let eventIds: string[] = [];
if (photoIds.length > 0) {
  const { data: photos } = await supabase.from("photos").select("event_id").in("id", photoIds);
  eventIds.push(...(photos || []).map(p => p.event_id));
}
if (videoIds.length > 0) {
  const { data: vids } = await supabase.from("videos").select("event_id").in("id", videoIds);
  eventIds.push(...(vids || []).map(v => v.event_id));
}
eventIds = [...new Set(eventIds)];

// Check shared events
const { data: events } = await supabase.from("events").select("id, is_shared").in("id", eventIds);
const hasSharedEvent = (events || []).some(e => e.is_shared);
```

**Step 4: Commit**

```bash
git add src/app/api/process-payment/route.ts
git commit -m "feat: process-payment supports video order items"
```

---

### Task 11: Update checkout content (frontend) to send video items

**Files:**
- Modify: `src/components/CheckoutContent.tsx`

**Step 1: Split cart items into photos and videos**

The checkout frontend currently sends `{ items, packages, coupon_code }`. Update to also send `video_items`:

```typescript
// Split cart items
const photoItems = cart.items.filter(i => !i.is_package && !i.is_video);
const videoItems = cart.items.filter(i => i.is_video);
const packageItems = cart.items.filter(i => i.is_package);

const body = {
  items: photoItems.map(i => ({
    photo_id: i.photo_id,
    event_id: i.event_id,
    photographer_id: i.photographer_id,
  })),
  video_items: videoItems.map(i => ({
    video_id: i.photo_id, // photo_id field holds video UUID
    event_id: i.event_id,
    photographer_id: i.photographer_id,
  })),
  packages: packageItems.map(i => ({
    event_id: i.event_id,
    photo_ids: i.package_photo_ids || [],
    photographer_id: i.photographer_id,
  })),
  coupon_code: couponCode || undefined,
};
```

**Step 2: Commit**

```bash
git add src/components/CheckoutContent.tsx
git commit -m "feat: checkout frontend sends video_items to API"
```

---

## Phase 7: Download & Minhas Compras

### Task 12: Update download API for videos

**Files:**
- Modify: `src/app/api/download/route.ts`

**Step 1: Support both photo_id and video_id parameters**

```typescript
export async function GET(request: NextRequest) {
  const photoId = request.nextUrl.searchParams.get("photo_id");
  const videoId = request.nextUrl.searchParams.get("video_id");

  if (!photoId && !videoId) {
    return NextResponse.json({ error: "photo_id or video_id required" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let storagePath: string;
  let filename: string;
  let contentType: string;
  let photographerId: string;
  let eventPhotographerId: string;

  if (videoId) {
    // Fetch video
    const { data: video } = await supabase
      .from("videos")
      .select("storage_path, original_filename, photographer_id, event_id, events!inner(photographer_id)")
      .eq("id", videoId)
      .single();

    if (!video) {
      return NextResponse.json({ error: "Video not found" }, { status: 404 });
    }

    storagePath = video.storage_path;
    filename = video.original_filename || `fotonatrip-${videoId.slice(0, 8)}.mp4`;
    contentType = "video/mp4";
    photographerId = video.photographer_id;
    eventPhotographerId = (video.events as any).photographer_id;
  } else {
    // Existing photo logic (unchanged)
    const { data: photo } = await supabase
      .from("photos")
      .select("storage_path, original_filename, photographer_id, event_id, events!inner(photographer_id)")
      .eq("id", photoId)
      .single();

    if (!photo) {
      return NextResponse.json({ error: "Photo not found" }, { status: 404 });
    }

    storagePath = photo.storage_path;
    filename = photo.original_filename || `fotonatrip-${photoId!.slice(0, 8)}.jpg`;
    contentType = "image/jpeg";
    photographerId = photo.photographer_id;
    eventPhotographerId = (photo.events as any).photographer_id;
  }

  // Check permissions (admin, photographer, event owner, or paid order)
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  const isAdmin = profile?.role === "admin";
  const isPhotographer = photographerId === user.id;
  const isEventOwner = eventPhotographerId === user.id;

  let orderItem: { id: string } | null = null;

  if (!isAdmin && !isPhotographer && !isEventOwner) {
    // Check paid order
    const itemFilter = videoId
      ? supabase.from("order_items").select("id, orders!inner(id, client_id, status)").eq("video_id", videoId)
      : supabase.from("order_items").select("id, orders!inner(id, client_id, status)").eq("photo_id", photoId!);

    const { data: item } = await itemFilter
      .eq("orders.client_id", user.id)
      .eq("orders.status", "paid")
      .limit(1)
      .single();

    if (!item) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    orderItem = item;
  }

  // Fetch file from CDN
  const fileUrl = `${CDN_URL}/${storagePath}`;
  const res = await fetch(fileUrl);

  if (!res.ok) {
    return NextResponse.json({ error: "Failed to fetch file" }, { status: 502 });
  }

  const blob = await res.blob();

  // Track download
  if (orderItem) {
    await supabase
      .from("order_items")
      .update({ downloaded_at: new Date().toISOString() })
      .eq("id", orderItem.id);
  }

  return new NextResponse(blob, {
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(blob.size),
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-cache",
    },
  });
}
```

**Step 2: Commit**

```bash
git add src/app/api/download/route.ts
git commit -m "feat: download API supports video_id parameter"
```

---

### Task 13: Update Minhas Compras with video support + download progress

**Files:**
- Modify: `src/app/minhas-compras/page.tsx`

**Step 1: Update interface and query**

```typescript
interface OrderItem {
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
}
```

Update the query to join videos:

```typescript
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
```

Map items:
```typescript
items: order.order_items?.map((item: any) => ({
  ...item,
  photo: item.photos || null,
  video: item.videos || null,
})) || [],
```

**Step 2: Add download progress state**

```typescript
const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});
```

**Step 3: Update download handler with progress bar**

```typescript
async function handleDownload(item: OrderItem) {
  const isVideo = !!item.video_id;
  const itemKey = item.id;

  if (isVideo) {
    // Video: download with progress tracking
    setDownloadProgress((prev) => ({ ...prev, [itemKey]: 0 }));

    try {
      const url = `/api/download?video_id=${item.video_id}`;
      const response = await fetch(url);

      if (!response.ok) throw new Error("Download failed");

      const contentLength = Number(response.headers.get("Content-Length"));
      const reader = response.body!.getReader();
      const chunks: Uint8Array[] = [];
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

      // Create blob and trigger download
      const blob = new Blob(chunks, { type: "video/mp4" });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `fotonatrip-${item.video_id!.slice(0, 8)}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);

      // Show completion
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
    // Photo: existing simple download
    setDownloading(item.id);
    try {
      const a = document.createElement("a");
      a.href = `/api/download?photo_id=${item.photo_id}`;
      a.download = `fotonatrip-${item.photo_id!.slice(0, 8)}.jpg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      if (item.photo) {
        const photoUrl = getPhotoUrl(item.photo.storage_path);
        window.open(photoUrl, "_blank");
      }
    }
    setTimeout(() => setDownloading(null), 1500);
  }
}
```

**Step 4: Update the item grid to show videos**

In the items grid, update the rendering to handle both photos and videos:

```tsx
{order.items.map((item) => {
  const isVideo = !!item.video_id;
  const thumbUrl = isVideo
    ? (item.video?.thumbnail_path ? getPhotoUrl(item.video.thumbnail_path) : "")
    : (item.photo?.watermark_path || item.photo?.storage_path
        ? getPhotoUrl(item.photo.watermark_path || item.photo.storage_path)
        : "");
  const progress = downloadProgress[item.id];

  return (
    <div key={item.id} className="flex flex-col gap-2">
      <div className={`relative group ${isVideo ? "aspect-video" : "aspect-[3/4]"} rounded-xl overflow-hidden bg-surface-light`}>
        {thumbUrl && (
          <img src={thumbUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
        )}
        {/* Video badge */}
        {isVideo && (
          <div className="absolute top-2 left-2 bg-black/60 text-white text-[10px] px-2 py-0.5 rounded flex items-center gap-1">
            <Film className="w-3 h-3" />
            {item.video?.duration_ms ? formatDuration(item.video.duration_ms) : "Vídeo"}
          </div>
        )}
        {/* Download overlay (desktop) */}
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
                  Baixar original
                </span>
              </div>
            )}
          </button>
        )}
        {/* Download progress overlay */}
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
      {/* Download button (always visible) */}
      {order.status === "paid" && progress === undefined && (
        <button
          onClick={() => handleDownload(item)}
          disabled={downloading === item.id}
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
```

**Step 5: Add imports**

```typescript
import { Film } from "lucide-react";
import { formatDuration } from "@/lib/video";
```

**Step 6: Commit**

```bash
git add src/app/minhas-compras/page.tsx
git commit -m "feat: minhas compras shows videos with download progress bar"
```

---

## Phase 8: Webhook & Final Touches

### Task 14: Update MP webhook for video order items

**Files:**
- Modify: `src/app/api/webhook/mercadopago/route.ts`

The webhook updates order status and triggers email notification. It already works at the order level (not item level), so it should work without changes for video items. However, verify:

1. The email notification (`notifySale`) should handle orders with video items
2. The webhook status update works at order level, not item level

**Review and test.** Likely no code changes needed.

---

### Task 15: Update admin stats if needed

The admin dashboard shows sales stats. The existing RPCs aggregate by orders and order_items. Since video items are also in order_items, they should be included automatically. Verify:

1. `admin_overview_totals` — sums order_items.price_cents → works for videos too
2. `admin_photographer_breakdown` — groups by photographer_id → works
3. `admin_sales_by_event` — joins order_items to photos to get event_id → **NEEDS UPDATE** for video items

The `admin_sales_by_event` RPC likely joins `order_items.photo_id` to `photos.event_id`. Video items have `photo_id = NULL`, so they'd be excluded.

**Fix:** Update the RPC to also join via `video_id → videos.event_id`:

```sql
-- In the sales by event query, use COALESCE:
LEFT JOIN photos p ON p.id = oi.photo_id
LEFT JOIN videos v ON v.id = oi.video_id
-- event_id = COALESCE(p.event_id, v.event_id)
```

This depends on the exact RPC SQL. Read `023_admin_stats_rpcs.sql` and adjust.

---

### Task 16: Update CLAUDE.md and docs

**Files:**
- Modify: `CLAUDE.md`
- Modify: `docs/estudo-suporte-video.md`

Update CLAUDE.md:
- Add `videos` table to database section
- Add `video_price_cents`, `video_count` to events table description
- Add `video_id` to order_items description
- Add `src/lib/video.ts` to project structure
- Add Celery/Redis to infrastructure table
- Add migration 029 reference
- Note that videos don't appear in facial search

Update the video study doc status to "Implementado".

**Step: Commit all final changes**

```bash
git add CLAUDE.md docs/estudo-suporte-video.md
git commit -m "docs: update CLAUDE.md and video study doc with implementation details"
```

---

## Execution Order Summary

| Phase | Task | Description | Depends on |
|-------|------|-------------|------------|
| 1 | 1 | Database migration 029 | — |
| 2 | 2 | Redis + Celery on Droplet | — |
| 3 | 3 | FastAPI /process-video endpoint | Task 2 |
| 4 | 4 | Video upload library (src/lib/video.ts) | — |
| 4 | 5 | Video price field on event forms | Task 1 |
| 4 | 6 | Videos tab on dashboard (upload + grid) | Tasks 1, 3, 4 |
| 5 | 7 | Videos section on public gallery | Tasks 1, 8 |
| 6 | 8 | Cart: is_video flag | — |
| 6 | 9 | Checkout: video_items support | Tasks 1, 8 |
| 6 | 10 | Process-payment: video support | Task 1 |
| 6 | 11 | Checkout frontend: send video_items | Task 8 |
| 7 | 12 | Download API: video support | Task 1 |
| 7 | 13 | Minhas Compras: video + progress bar | Tasks 1, 12 |
| 8 | 14 | Webhook review | Task 1 |
| 8 | 15 | Admin stats RPC fix | Task 1 |
| 8 | 16 | Docs update | All |

**Parallelizable:** Tasks 1+2+4+8 can run in parallel (no dependencies). Tasks 5+6 can run after Task 1. Tasks 9+10+11+12 can run after Tasks 1+8.
