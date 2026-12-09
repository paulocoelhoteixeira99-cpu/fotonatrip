import { Resend } from "resend";
import { createClient } from "@supabase/supabase-js";

function formatCents(cents: number): string {
  return `R$ ${(cents / 100).toFixed(2).replace(".", ",")}`;
}

export async function notifySale(orderId: string) {
  try {
    if (!process.env.RESEND_API_KEY) {
      console.warn("Email: RESEND_API_KEY not set, skipping notification");
      return;
    }
    const resend = new Resend(process.env.RESEND_API_KEY);
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );

    // Check if already notified (anti-duplicate)
    const { data: order } = await supabase
      .from("orders")
      .select("id, notified_at, created_at")
      .eq("id", orderId)
      .single();

    if (!order || order.notified_at) return;

    // Fetch order items with photographer, event info and is_shared
    const { data: items } = await supabase
      .from("order_items")
      .select(`
        price_cents,
        photographer_id,
        photo_id,
        photos!inner(event_id, events!inner(title, is_shared))
      `)
      .eq("order_id", orderId);

    if (!items || items.length === 0) return;

    // Group by photographer
    const byPhotographer = new Map<
      string,
      { totalCents: number; photoCount: number; events: Set<string>; hasSharedEvent: boolean }
    >();

    for (const item of items) {
      const pid = item.photographer_id;
      const photo = item as unknown as { photos: { events: { title: string; is_shared: boolean } } };
      const eventTitle = photo.photos?.events?.title || "Evento";
      const isShared = photo.photos?.events?.is_shared || false;
      const existing = byPhotographer.get(pid) || {
        totalCents: 0,
        photoCount: 0,
        events: new Set<string>(),
        hasSharedEvent: false,
      };
      existing.totalCents += item.price_cents;
      existing.photoCount += 1;
      existing.events.add(eventTitle);
      if (isShared) existing.hasSharedEvent = true;
      byPhotographer.set(pid, existing);
    }

    const isSinglePhotographer = byPhotographer.size === 1;

    // Send email to each photographer
    for (const [photographerId, data] of byPhotographer) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", photographerId)
        .single();

      const { data: photographer } = await supabase
        .from("photographers")
        .select("mp_access_token")
        .eq("id", photographerId)
        .single();

      const { data: authUser } = await supabase.auth.admin.getUserById(photographerId);
      const email = authUser?.user?.email;
      if (!email) continue;

      const hasMpConnected = !!photographer?.mp_access_token;
      const repasseCents = Math.round(data.totalCents * 0.93);
      const eventList = [...data.events].join(", ");
      const nome = profile?.full_name?.split(" ")[0] || "Fotógrafo";

      // Determine payment type:
      // Marketplace (instant) = single photographer + no shared events + MP connected
      const isMarketplace = isSinglePhotographer && !data.hasSharedEvent && hasMpConnected;
      const isOwnEventNoMp = isSinglePhotographer && !data.hasSharedEvent && !hasMpConnected;

      let paymentInfoHtml: string;

      if (isMarketplace) {
        // Instant payment via marketplace split
        paymentInfoHtml = `
            <p style="font-size: 14px; color: #0d9668; font-weight: bold;">
              ✅ Valor já depositado na sua conta Mercado Pago!
            </p>
            <p style="font-size: 14px; color: #666;">
              Como sua conta MP está conectada, o repasse de ${formatCents(repasseCents)} foi feito automaticamente no ato do pagamento.
            </p>`;
      } else if (isOwnEventNoMp) {
        // Platform payout + PS to connect MP
        paymentInfoHtml = `
            <p style="font-size: 14px; color: #666;">
              O repasse será incluído no próximo lote de pagamento (toda sexta-feira, mínimo R$10,00).
            </p>
            <div style="background: #fffbeb; border: 1px solid #f59e0b; border-radius: 8px; padding: 16px; margin: 16px 0;">
              <p style="margin: 0; font-size: 14px; color: #92400e;">
                <strong>💡 Dica:</strong> Quer receber suas vendas no ato do pagamento? Conecte uma conta do Mercado Pago no seu perfil!
              </p>
              <div style="text-align: center; margin-top: 12px;">
                <a href="https://www.fotonatrip.com.br/dashboard/configuracoes"
                   style="background: #f59e0b; color: white; padding: 8px 20px; border-radius: 6px; text-decoration: none; font-weight: bold; font-size: 13px;">
                  Configurar Mercado Pago
                </a>
              </div>
            </div>`;
      } else {
        // Shared event or multi-photographer — always platform
        paymentInfoHtml = `
            <p style="font-size: 14px; color: #666;">
              O repasse será incluído no próximo lote de pagamento (toda sexta-feira, mínimo R$10,00).
            </p>`;
      }

      await resend.emails.send({
        from: "Fotonatrip <vendas@fotonatrip.com.br>",
        to: email,
        subject: "Nova venda no Fotonatrip!",
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 20px;">
            <div style="text-align: center; margin-bottom: 24px;">
              <h1 style="color: #0d9668; margin: 0; font-size: 24px;">Fotonatrip</h1>
            </div>
            <p style="font-size: 16px;">Olá, <strong>${nome}</strong>!</p>
            <p style="font-size: 16px;">Você acabou de realizar uma venda! 🎉</p>
            <div style="background: #f5f5f5; border-radius: 12px; padding: 20px; margin: 20px 0;">
              <p style="margin: 8px 0;"><strong>Evento:</strong> ${eventList}</p>
              <p style="margin: 8px 0;"><strong>Fotos vendidas:</strong> ${data.photoCount}</p>
              <p style="margin: 8px 0;"><strong>Valor total:</strong> ${formatCents(data.totalCents)}</p>
              <p style="margin: 8px 0; color: #0d9668; font-size: 18px;"><strong>Seu repasse: ${formatCents(repasseCents)}</strong></p>
            </div>
            ${paymentInfoHtml}
            <div style="text-align: center; margin-top: 24px;">
              <a href="https://www.fotonatrip.com.br/dashboard/vendas"
                 style="background: #0d9668; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold;">
                Ver minhas vendas
              </a>
            </div>
            <hr style="margin: 24px 0; border: none; border-top: 1px solid #eee;" />
            <p style="font-size: 12px; color: #999; text-align: center;">
              Fotonatrip — Suas fotos, sua história<br/>
              www.fotonatrip.com.br
            </p>
          </div>
        `,
      });
    }

    // Mark as notified
    await supabase
      .from("orders")
      .update({ notified_at: new Date().toISOString() })
      .eq("id", orderId);

    console.log(`Email: notified sale for order ${orderId}`);
  } catch (err) {
    console.error("Email notification error:", err);
    // Never throw — email failure must not break payment flow
  }
}

export async function sendRecoveryEmail(params: {
  email: string;
  firstName: string;
  eventName: string;
  eventId: string;
  couponCode: string;
}) {
  if (!process.env.RESEND_API_KEY) {
    console.warn("Email: RESEND_API_KEY not set, skipping recovery email");
    return false;
  }
  const resend = new Resend(process.env.RESEND_API_KEY);

  const eventLink = `https://www.fotonatrip.com.br/eventos/${params.eventId}`;

  await resend.emails.send({
    from: "Fotonatrip <vendas@fotonatrip.com.br>",
    to: params.email,
    subject: `Ei ${params.firstName}, suas fotos do ${params.eventName} vão expirar! 📸`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 20px;">
        <div style="text-align: center; margin-bottom: 24px;">
          <h1 style="color: #0d9668; margin: 0; font-size: 24px;">Fotonatrip</h1>
        </div>
        <p style="font-size: 16px;">Ei, <strong>${params.firstName}</strong>!</p>
        <p style="font-size: 16px;">Você participou do <strong>${params.eventName}</strong>, lembra?</p>
        <p style="font-size: 15px; color: #444;">
          As fotos do seu evento em breve serão excluídas do site. Sabemos que às vezes a gente fica na dúvida sobre quais fotos levar — por isso estamos te oferecendo um cupom especial:
        </p>
        <div style="background: #0d9668; border-radius: 12px; padding: 24px; margin: 24px 0; text-align: center;">
          <p style="margin: 0 0 4px; font-size: 13px; color: rgba(255,255,255,0.8); text-transform: uppercase; letter-spacing: 1px;">Seu cupom</p>
          <p style="margin: 0; font-size: 28px; font-weight: bold; color: white; letter-spacing: 2px;">${params.couponCode}</p>
          <p style="margin: 8px 0 0; font-size: 15px; color: rgba(255,255,255,0.9);">50% de desconto em todas as fotos</p>
        </div>
        <p style="font-size: 15px; color: #444; text-align: center;">
          É só acessar o evento, escolher suas fotos e aplicar o cupom no checkout.
        </p>
        <div style="text-align: center; margin-top: 24px;">
          <a href="${eventLink}"
             style="background: #0d9668; color: white; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 16px;">
            Garantir minhas fotos
          </a>
        </div>
        <hr style="margin: 32px 0 16px; border: none; border-top: 1px solid #eee;" />
        <p style="font-size: 12px; color: #999; text-align: center;">
          Não quer mais receber esses emails? Basta ignorar — não enviaremos novamente para este evento.<br/><br/>
          Fotonatrip — Suas fotos, sua história<br/>
          www.fotonatrip.com.br
        </p>
      </div>
    `,
  });

  return true;
}

export async function notifyPayout(batchId: string) {
  try {
    if (!process.env.RESEND_API_KEY) {
      console.warn("Email: RESEND_API_KEY not set, skipping payout notification");
      return;
    }
    const resend = new Resend(process.env.RESEND_API_KEY);
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
    );

    // Get batch info
    const { data: batch } = await supabase
      .from("payout_batches")
      .select("id, photographer_id, total_cents, items_count, pix_key")
      .eq("id", batchId)
      .single();

    if (!batch) return;

    // Get photographer name and email
    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", batch.photographer_id)
      .single();

    const { data: authUser } = await supabase.auth.admin.getUserById(batch.photographer_id);
    const email = authUser?.user?.email;
    if (!email) return;

    const nome = profile?.full_name?.split(" ")[0] || "Fotógrafo";

    await resend.emails.send({
      from: "Fotonatrip <vendas@fotonatrip.com.br>",
      to: email,
      subject: "Repasse realizado!",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 20px;">
          <div style="text-align: center; margin-bottom: 24px;">
            <h1 style="color: #0d9668; margin: 0; font-size: 24px;">Fotonatrip</h1>
          </div>
          <p style="font-size: 16px;">Olá, <strong>${nome}</strong>!</p>
          <p style="font-size: 16px;">Seu repasse foi realizado com sucesso! 💸</p>
          <div style="background: #f5f5f5; border-radius: 12px; padding: 20px; margin: 20px 0;">
            <p style="margin: 8px 0; color: #0d9668; font-size: 22px; text-align: center;"><strong>${formatCents(batch.total_cents)}</strong></p>
            <p style="margin: 8px 0; text-align: center; color: #666;">${batch.items_count} foto${batch.items_count !== 1 ? "s" : ""} vendida${batch.items_count !== 1 ? "s" : ""}</p>
            ${batch.pix_key ? `<p style="margin: 8px 0; text-align: center; font-size: 13px; color: #999;">Pix: ${batch.pix_key}</p>` : ""}
          </div>
          <p style="font-size: 14px; color: #666; text-align: center;">
            O valor foi enviado para sua chave Pix cadastrada. Verifique sua conta bancária.
          </p>
          <div style="text-align: center; margin-top: 24px;">
            <a href="https://www.fotonatrip.com.br/dashboard/vendas"
               style="background: #0d9668; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold;">
              Ver minhas vendas
            </a>
          </div>
          <hr style="margin: 24px 0; border: none; border-top: 1px solid #eee;" />
          <p style="font-size: 12px; color: #999; text-align: center;">
            Fotonatrip — Suas fotos, sua história<br/>
            www.fotonatrip.com.br
          </p>
        </div>
      `,
    });

    console.log(`Email: notified payout for batch ${batchId}`);
  } catch (err) {
    console.error("Payout email notification error:", err);
  }
}
