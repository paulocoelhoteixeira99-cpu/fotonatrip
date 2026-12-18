"use client";

import { motion, useInView } from "framer-motion";
import { useRef, useEffect, useState } from "react";
import {
  ScanFace,
  DollarSign,
  BadgeCheck,
  Upload,
  Zap,
  Smartphone,
  Handshake,
  ImageDown,
} from "lucide-react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

const benefits = [
  {
    icon: ScanFace,
    title: "Busca facial com IA",
    description:
      "Tire uma selfie e encontre suas fotos em segundos, mesmo em eventos com milhares de pessoas.",
    highlight: true,
  },
  {
    icon: DollarSign,
    title: "Apenas 7% de comissão",
    description:
      "A menor taxa do mercado. Você define o preço, você fica com a maior parte.",
    highlight: false,
  },
  {
    icon: BadgeCheck,
    title: "Gratuito, sem mensalidade",
    description:
      "R$0 para começar, R$0 por mês. Só paga comissão quando vender.",
    highlight: false,
  },
  {
    icon: Upload,
    title: "Upload ilimitado",
    description:
      "Envie quantas fotos quiser, sem limite por evento. A plataforma aguenta.",
    highlight: false,
  },
  {
    icon: Zap,
    title: "Receba via Pix",
    description:
      "Vendeu? O dinheiro cai direto na sua conta. Sem intermediários, sem esperar repasses.",
    highlight: false,
  },
  {
    icon: Smartphone,
    title: "100% no navegador",
    description:
      "Funciona no celular e no computador. Sem baixar nenhum aplicativo.",
    highlight: false,
  },
  {
    icon: Handshake,
    title: "Eventos compartilhados",
    description:
      "Fotografou com amigo? Convide para o evento e as vendas são divididas automaticamente.",
    highlight: false,
  },
  {
    icon: ImageDown,
    title: "Fotos em alta qualidade",
    description:
      "Marca d'água automática na preview. Após a compra, download em resolução original.",
    highlight: false,
  },
];

export default function ForPhotographers() {
  const ref = useRef(null);
  const isInView = useInView(ref, { once: true, margin: "-100px" });
  const [isPhotographer, setIsPhotographer] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        supabase
          .from("profiles")
          .select("role")
          .eq("id", user.id)
          .single()
          .then(({ data }) => {
            if (data?.role === "photographer" || data?.role === "admin") {
              setIsPhotographer(true);
            }
          });
      }
    });
  }, []);

  return (
    <section id="recursos" className="relative py-32" ref={ref}>
      <div className="absolute inset-0">
        <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-border to-transparent" />
        <div className="absolute bottom-1/3 left-1/4 w-[500px] h-[500px] bg-primary/5 rounded-full blur-[120px]" />
        <div className="absolute top-1/2 right-0 -translate-y-1/2 w-[600px] h-[400px] bg-primary/5 rounded-full blur-[120px]" />
      </div>

      <div className="relative max-w-7xl mx-auto px-6">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={isInView ? { opacity: 1, y: 0 } : {}}
          transition={{ duration: 0.6 }}
          className="text-center mb-16"
        >
          <span className="text-sm text-primary font-medium uppercase tracking-wider">
            A plataforma
          </span>
          <h2 className="mt-4 text-4xl md:text-5xl font-bold tracking-tight">
            Tudo que você precisa,{" "}
            <span className="gradient-text">em um só lugar</span>
          </h2>
          <p className="mt-4 text-muted text-lg max-w-2xl mx-auto">
            Para fotógrafos venderem com a menor taxa do mercado. Para clientes
            encontrarem suas fotos com uma selfie.
          </p>
        </motion.div>

        {/* Cards grid */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {benefits.map((benefit, i) => (
            <motion.div
              key={benefit.title}
              initial={{ opacity: 0, y: 40 }}
              animate={isInView ? { opacity: 1, y: 0 } : {}}
              transition={{ duration: 0.5, delay: i * 0.07 }}
              className={`group rounded-2xl p-7 transition-all duration-300 hover:-translate-y-1 ${
                benefit.highlight
                  ? "bg-gradient-to-br from-primary/10 via-surface-light to-surface border border-primary/20 glow-green sm:col-span-2 lg:col-span-2"
                  : "glass hover:bg-white/5"
              }`}
            >
              <div
                className={`w-12 h-12 rounded-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform ${
                  benefit.highlight ? "bg-primary/20" : "bg-white/5"
                }`}
              >
                <benefit.icon
                  className={`w-5 h-5 ${
                    benefit.highlight ? "text-primary" : "text-muted"
                  } group-hover:text-primary transition-colors`}
                />
              </div>
              <h3 className={`font-semibold mb-2 ${benefit.highlight ? "text-lg" : "text-sm"}`}>
                {benefit.title}
              </h3>
              <p className={`text-muted leading-relaxed ${benefit.highlight ? "text-sm" : "text-xs"}`}>
                {benefit.description}
              </p>
            </motion.div>
          ))}
        </div>

        {/* Pitch + CTA */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={isInView ? { opacity: 1, y: 0 } : {}}
          transition={{ duration: 0.6, delay: 0.5 }}
          className="mt-20 text-center max-w-2xl mx-auto"
        >
          <h3 className="text-3xl md:text-4xl font-bold tracking-tight leading-tight">
            Venda suas fotos com a{" "}
            <span className="gradient-text">menor taxa</span> do mercado
          </h3>
          <p className="mt-4 text-muted text-lg leading-relaxed">
            Cadastre-se gratuitamente, envie suas fotos e deixe a inteligência
            artificial conectar seus clientes às fotos deles. Você foca no que
            faz de melhor: fotografar.
          </p>
          <div className="mt-8 flex flex-col sm:flex-row justify-center gap-4">
            <Link
              href="/buscar"
              className="flex items-center justify-center gap-2 bg-primary hover:bg-primary-dark text-white px-8 py-4 rounded-full transition-all font-medium glow-green hover:scale-105"
            >
              Buscar minhas fotos
            </Link>
            <Link
              href={isPhotographer ? "/dashboard" : "/cadastro"}
              className="flex items-center justify-center gap-2 glass hover:bg-white/10 text-foreground px-8 py-4 rounded-full transition-all font-medium hover:scale-105"
            >
              {isPhotographer ? "Acessar Dashboard" : "Cadastrar grátis como fotógrafo"}
            </Link>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
