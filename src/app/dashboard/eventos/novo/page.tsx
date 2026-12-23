"use client";

import { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, CalendarClock, DollarSign, Package, Users, Info, ScanFace, Hash, ImagePlus, Trash2 } from "lucide-react";
import Link from "next/link";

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

type EventStatus = "active" | "inactive" | "scheduled";

export default function NovoEventoPage() {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventDateEnd, setEventDateEnd] = useState("");
  const [status, setStatus] = useState<EventStatus>("active");
  const [scheduledAt, setScheduledAt] = useState("");
  const [priceInput, setPriceInput] = useState("15,00");
  const [packagePriceInput, setPackagePriceInput] = useState("");
  const [videoPriceInput, setVideoPriceInput] = useState("");
  const [searchType, setSearchType] = useState<"face" | "number" | "both">("face");
  const [isShared, setIsShared] = useState(false);
  const [commissionPct, setCommissionPct] = useState("10");
  const [cities, setCities] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [hasPixKey, setHasPixKey] = useState<boolean | null>(null);
  const router = useRouter();
  const supabase = createClient();

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from("photographers")
        .select("pix_key, pix_key_type")
        .eq("id", user.id)
        .single();
      setHasPixKey(!!(data?.pix_key && data?.pix_key_type));
    })();
  }, []);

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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      setError("Você precisa estar logado.");
      setLoading(false);
      return;
    }

    const priceCents = Math.round(parseFloat(priceInput.replace(",", ".")) * 100);
    if (isNaN(priceCents) || priceCents <= 0) {
      setError("Informe um preço válido por foto.");
      setLoading(false);
      return;
    }

    const packageCents = packagePriceInput
      ? Math.round(parseFloat(packagePriceInput.replace(",", ".")) * 100)
      : null;

    if (packageCents !== null && (isNaN(packageCents) || packageCents <= 0)) {
      setError("Informe um preço válido para o pacote ou deixe em branco.");
      setLoading(false);
      return;
    }

    const videoCents = videoPriceInput
      ? Math.round(parseFloat(videoPriceInput.replace(",", ".")) * 100)
      : null;

    if (videoCents !== null && (isNaN(videoCents) || videoCents <= 0)) {
      setError("Informe um preço válido para vídeos ou deixe em branco.");
      setLoading(false);
      return;
    }

    if (status === "scheduled" && !scheduledAt) {
      setError("Informe a data de ativação para eventos agendados.");
      setLoading(false);
      return;
    }

    const commissionPctNum = isShared ? parseInt(commissionPct) : 0;
    if (isShared && (isNaN(commissionPctNum) || commissionPctNum < 1 || commissionPctNum > 50)) {
      setError("A comissão do anfitrião deve ser entre 1% e 50%.");
      setLoading(false);
      return;
    }

    const { data: eventData, error } = await supabase.from("events").insert({
      photographer_id: user.id,
      title,
      description: description || null,
      location: location || null,
      city: city || null,
      state: state || null,
      event_date: eventDate || null,
      event_date_end: eventDateEnd || null,
      status,
      scheduled_at: status === "scheduled" ? new Date(scheduledAt).toISOString() : null,
      price_per_photo_cents: priceCents,
      package_price_cents: packageCents,
      video_price_cents: videoCents,
      search_type: searchType,
      is_shared: isShared,
      collaborator_commission_pct: isShared ? commissionPctNum : 0,
    }).select("id").single();

    if (error || !eventData) {
      setError("Erro ao criar evento. Tente novamente.");
      setLoading(false);
      return;
    }

    // Upload cover photo if selected
    if (coverFile) {
      try {
        const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
        const API_KEY = process.env.NEXT_PUBLIC_API_KEY || "";
        const formData = new FormData();
        formData.append("file", coverFile);
        formData.append("photographer_id", user.id);
        formData.append("event_id", eventData.id);
        const coverRes = await fetch(`${API_URL}/upload-cover`, {
          method: "POST",
          headers: { Authorization: `Bearer ${API_KEY}` },
          body: formData,
        });
        if (coverRes.ok) {
          const { cover_url } = await coverRes.json();
          await supabase.from("events").update({ cover_url }).eq("id", eventData.id);
        }
      } catch {
        // Cover upload failed silently — event was created successfully
      }
    }

    router.push("/dashboard/eventos");
  }

  return (
    <div className="max-w-2xl">
      <Link
        href="/dashboard/eventos"
        className="flex items-center gap-2 text-sm text-muted hover:text-foreground transition-colors mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        Voltar para eventos
      </Link>

      <h1 className="text-2xl font-bold mb-2">Novo evento</h1>
      <p className="text-muted text-sm mb-8">
        Preencha as informações do evento para começar a enviar fotos.
      </p>

      {hasPixKey === false && (
        <div className="glass rounded-2xl p-6 mb-6 border border-yellow-400/30">
          <p className="text-sm text-yellow-400 font-medium mb-2">
            Cadastre sua chave Pix para criar eventos
          </p>
          <p className="text-xs text-muted mb-4">
            Você precisa ter uma chave Pix cadastrada nas configurações para poder receber o valor das suas vendas.
          </p>
          <Link
            href="/dashboard/configuracoes"
            className="inline-flex items-center gap-2 bg-primary hover:bg-primary-dark text-white px-5 py-2.5 rounded-xl font-medium transition-colors text-sm"
          >
            Ir para configurações
          </Link>
        </div>
      )}

      <form onSubmit={handleSubmit} className={`space-y-6 ${hasPixKey === false ? "opacity-40 pointer-events-none" : ""}`}>
        <div>
          <label className="text-sm text-muted mb-2 block">
            Nome do evento *
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex: Reveillon Copacabana 2026"
            required
            className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary transition-colors placeholder:text-muted/50"
          />
        </div>

        <div>
          <label className="text-sm text-muted mb-2 block">Descrição</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descreva o evento..."
            rows={3}
            className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary transition-colors placeholder:text-muted/50 resize-none"
          />
        </div>

        {/* Cover photo */}
        <div>
          <label className="text-sm text-muted mb-2 block">Foto de capa</label>
          {coverPreview ? (
            <div className="group relative w-full aspect-[16/9] rounded-xl overflow-hidden border border-border">
              <img src={coverPreview} alt="Capa" className="w-full h-full object-cover" />
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-all flex items-center justify-center opacity-0 group-hover:opacity-100">
                <button
                  type="button"
                  onClick={() => { setCoverFile(null); setCoverPreview(null); }}
                  className="p-3 bg-red-500/80 hover:bg-red-500 rounded-xl text-white transition-colors"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              </div>
            </div>
          ) : (
            <label className="flex flex-col items-center justify-center w-full aspect-[16/9] rounded-xl border-2 border-dashed border-border hover:border-primary/50 cursor-pointer transition-colors bg-white/5">
              <ImagePlus className="w-8 h-8 text-muted mb-2" />
              <span className="text-xs text-muted">Clique para selecionar uma imagem</span>
              <span className="text-[10px] text-muted/60 mt-1">Esta imagem não será vendida, serve apenas como capa do evento</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setCoverFile(file);
                    setCoverPreview(URL.createObjectURL(file));
                  }
                  e.target.value = "";
                }}
              />
            </label>
          )}
        </div>

        <div>
          <label className="text-sm text-muted mb-2 block">Local</label>
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Ex: Praia de Copacabana"
            className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary transition-colors placeholder:text-muted/50"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-sm text-muted mb-2 block">Estado</label>
            <select
              value={state}
              onChange={(e) => { setState(e.target.value); setCity(""); fetchCities(e.target.value); }}
              className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary transition-colors [color-scheme:dark]"
            >
              <option value="">Selecione</option>
              {BRAZILIAN_STATES.map((s) => (
                <option key={s.uf} value={s.uf}>{s.uf} - {s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-sm text-muted mb-2 block">Cidade</label>
            <input
              type="text"
              list="cities-list-novo"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder={state ? "Digite para buscar..." : "Selecione o estado primeiro"}
              disabled={!state}
              className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary transition-colors placeholder:text-muted/50 disabled:opacity-50"
            />
            <datalist id="cities-list-novo">
              {cities.map((c) => <option key={c} value={c} />)}
            </datalist>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-sm text-muted mb-2 block">
              Data início
            </label>
            <input
              type="date"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary transition-colors [color-scheme:dark]"
            />
          </div>
          <div>
            <label className="text-sm text-muted mb-2 block">
              Data fim
            </label>
            <input
              type="date"
              value={eventDateEnd}
              onChange={(e) => setEventDateEnd(e.target.value)}
              className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary transition-colors [color-scheme:dark]"
            />
          </div>
        </div>

        {/* Status */}
        <div>
          <label className="text-sm text-muted mb-2 block">
            Status do evento
          </label>
          <div className="flex gap-2">
            {(["active", "inactive", "scheduled"] as const).map((s) => {
              const labels = { active: "Ativo", inactive: "Inativo", scheduled: "Agendado" };
              const colors = {
                active: status === s ? "bg-primary text-white" : "glass hover:bg-white/10 text-muted",
                inactive: status === s ? "bg-muted/30 text-foreground" : "glass hover:bg-white/10 text-muted",
                scheduled: status === s ? "bg-yellow-500/20 text-yellow-400 border-yellow-500/30" : "glass hover:bg-white/10 text-muted",
              };
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatus(s)}
                  className={`flex-1 py-2.5 rounded-xl text-sm font-medium transition-colors border border-transparent ${colors[s]}`}
                >
                  {labels[s]}
                </button>
              );
            })}
          </div>
          {status === "scheduled" && (
            <div className="mt-3">
              <label className="text-xs text-muted mb-1.5 block flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5" />
                Data e hora de liberação das fotos
              </label>
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="w-full bg-white/5 border border-border rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-primary transition-colors [color-scheme:dark]"
              />
            </div>
          )}
        </div>

        {/* Search Type */}
        <div className="glass rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-medium flex items-center gap-2">
            <ScanFace className="w-4 h-4 text-primary" />
            Tipo de busca
          </h3>
          <p className="text-xs text-muted">
            Como os clientes vão encontrar suas fotos neste evento.
          </p>
          <div className="flex gap-2">
            {([
              { value: "face" as const, label: "Reconhecimento facial", icon: ScanFace },
              { value: "number" as const, label: "Número", icon: Hash },
              // TODO: reativar quando servidor tiver 8GB RAM (ambos consome muita memoria)
              // { value: "both" as const, label: "Ambos", icon: null },
            ]).map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => setSearchType(value)}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium transition-colors border border-transparent ${
                  searchType === value
                    ? "bg-primary text-white"
                    : "glass hover:bg-white/10 text-muted"
                }`}
              >
                {Icon && <Icon className="w-4 h-4" />}
                {label}
              </button>
            ))}
          </div>
          {searchType === "number" && (
            <p className="text-xs text-red-400 bg-red-500/5 border border-red-500/20 rounded-lg px-3 py-2">
              Atenção: com esta opção, o reconhecimento facial estará desativado. Clientes encontrarão fotos apenas pelo número (ex: peito de corrida).
            </p>
          )}
          {/* TODO: reativar quando servidor tiver 8GB RAM
          {searchType === "both" && (
            <p className="text-xs text-muted bg-primary/5 border border-primary/20 rounded-lg px-3 py-2">
              As fotos serão processadas com reconhecimento facial e OCR para detectar números automaticamente.
            </p>
          )} */}
        </div>

        {/* Pricing */}
        <div className="glass rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-medium flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-primary" />
            Preços
          </h3>

          <div>
            <label className="text-xs text-muted mb-1.5 block">Preco por foto *</label>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted">R$</span>
              <input
                type="text"
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                placeholder="15,00"
                className="w-32 bg-surface border border-border rounded-lg px-3 py-2 text-sm focus:border-primary focus:outline-none transition-colors"
              />
            </div>
          </div>

          <div>
            <label className="text-xs text-muted mb-1.5 block flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5" />
              Preco do pacote (todas as fotos reconhecidas)
            </label>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted">R$</span>
              <input
                type="text"
                value={packagePriceInput}
                onChange={(e) => setPackagePriceInput(e.target.value)}
                placeholder="Opcional"
                className="w-32 bg-surface border border-border rounded-lg px-3 py-2 text-sm focus:border-primary focus:outline-none transition-colors"
              />
            </div>
            <p className="text-xs text-muted mt-1.5">
              Se preenchido, o cliente tera a opcao de comprar todas as suas fotos reconhecidas por este valor.
            </p>
          </div>

          {/* Video price */}
          <div>
            <label className="text-xs text-muted mb-1.5 block">
              <DollarSign className="w-3.5 h-3.5 inline mr-1" />
              Preço por vídeo (R$)
            </label>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted">R$</span>
              <input
                type="text"
                inputMode="decimal"
                value={videoPriceInput}
                onChange={(e) => setVideoPriceInput(e.target.value)}
                placeholder="Ex: 25,00"
                className="w-32 bg-surface border border-border rounded-lg px-3 py-2 text-sm focus:border-primary focus:outline-none transition-colors"
              />
            </div>
            <p className="text-xs text-muted mt-1.5">
              Preço único para todos os vídeos do evento. Deixe vazio se não for enviar vídeos.
            </p>
          </div>
        </div>

        {/* Evento compartilhado */}
        <div className="glass rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-medium flex items-center gap-2">
            <Users className="w-4 h-4 text-primary" />
            Evento compartilhado
          </h3>

          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={isShared}
              onChange={(e) => setIsShared(e.target.checked)}
              className="w-5 h-5 rounded border-border bg-white/5 text-primary focus:ring-primary accent-[#0d9668]"
            />
            <span className="text-sm">Permitir que outros fotografos enviem fotos neste evento</span>
          </label>

          {isShared && (
            <>
              <div>
                <label className="text-xs text-muted mb-1.5 block">Comissao do anfitriao (%)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={commissionPct}
                    onChange={(e) => setCommissionPct(e.target.value)}
                    className="w-24 bg-surface border border-border rounded-lg px-3 py-2 text-sm focus:border-primary focus:outline-none transition-colors"
                  />
                  <span className="text-sm text-muted">%</span>
                </div>
                <p className="text-xs text-muted mt-1.5">
                  Percentual que voce recebe sobre vendas de fotos dos colaboradores (1% a 50%).
                </p>
              </div>

              <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 space-y-2">
                <div className="flex items-center gap-2 text-sm font-medium text-primary">
                  <Info className="w-4 h-4" />
                  Como funciona o recebimento?
                </div>
                <ul className="text-xs text-muted space-y-1">
                  <li>A plataforma recebe 100% das vendas e faz o repasse semanal via Pix</li>
                  <li>Suas fotos vendidas: voce recebe 93% (plataforma fica com 7%)</li>
                  <li>Fotos de colaboradores: voce recebe {commissionPct || 0}% de comissao</li>
                  <li>Repasses gerados toda sexta-feira com valor mínimo de R$10,00</li>
                </ul>
              </div>

              <p className="text-xs text-yellow-400/80 bg-yellow-400/10 rounded-lg px-3 py-2">
                Uma vez criado como evento compartilhado, essa opcao nao pode ser desativada.
              </p>
            </>
          )}
        </div>

        {error && (
          <p className="text-red-400 text-sm bg-red-400/10 rounded-xl px-4 py-3">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="bg-primary hover:bg-primary-dark text-white px-8 py-3 rounded-xl font-medium transition-colors disabled:opacity-50 flex items-center gap-2"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            "Criar evento"
          )}
        </button>
      </form>
    </div>
  );
}
