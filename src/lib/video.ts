const API_URL = process.env.NEXT_PUBLIC_API_URL;
const API_KEY = process.env.NEXT_PUBLIC_API_KEY;

export interface VideoProcessResult {
  original_path: string;
  thumbnail_path: string;
  file_size: number;
  duration_ms: number;
}

export function uploadVideo(
  file: File,
  photographerId: string,
  eventId: string,
  signal?: AbortSignal,
  onProgress?: (percent: number) => void
): Promise<VideoProcessResult | null> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const formData = new FormData();
    formData.append("file", file);
    formData.append("photographer_id", photographerId);
    formData.append("event_id", eventId);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const percent = Math.round((event.loaded / event.total) * 100);
        onProgress(percent);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const result: VideoProcessResult = JSON.parse(xhr.responseText);
          resolve(result);
        } catch {
          reject(new Error("Resposta invalida do servidor"));
        }
      } else {
        try {
          const err = JSON.parse(xhr.responseText);
          reject(new Error(err.detail || "Erro ao processar video"));
        } catch {
          reject(new Error("Erro ao processar video"));
        }
      }
    };

    xhr.onerror = () => {
      reject(new Error("Erro de conexao com o servidor"));
    };

    xhr.onabort = () => {
      resolve(null);
    };

    if (signal) {
      signal.addEventListener("abort", () => {
        xhr.abort();
      });
    }

    xhr.open("POST", `${API_URL}/process-video`);
    xhr.setRequestHeader("Authorization", `Bearer ${API_KEY}`);
    xhr.send(formData);
  });
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function validateVideoFile(file: File): string | null {
  if (file.type !== "video/mp4" && file.type !== "video/quicktime") {
    return "Formato não suportado. Envie MP4 ou MOV.";
  }

  const maxSize = 500 * 1024 * 1024;
  if (file.size > maxSize) {
    return "Vídeo muito grande (máx 500MB).";
  }

  return null;
}
