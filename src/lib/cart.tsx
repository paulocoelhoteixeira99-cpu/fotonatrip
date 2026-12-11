"use client";

import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";

function trackCart(action: string, event_id?: string, photo_id?: string, price_cents?: number) {
  try {
    const sid = sessionStorage.getItem("fnt_sid");
    if (!sid) return;
    const supabase = createClient();
    supabase.from("cart_events").insert({
      session_id: sid,
      event_id: event_id || null,
      photo_id: photo_id || null,
      action,
      price_cents: price_cents || null,
    }).then(() => {});
  } catch {}
}

export interface CartItem {
  photo_id: string;
  event_id: string;
  event_title: string;
  photographer_name: string;
  photographer_id: string;
  price_cents: number;
  watermark_url: string;
  is_package?: boolean;
  package_photo_ids?: string[];
  package_photo_count?: number;
  is_video?: boolean;
}

interface CartContextType {
  items: CartItem[];
  addItem: (item: CartItem) => void;
  addPackage: (pkg: CartItem) => void;
  removeItem: (photo_id: string) => void;
  clearCart: () => void;
  isInCart: (photo_id: string) => boolean;
  isPackageInCart: (event_id: string) => boolean;
  totalCents: number;
  count: number;
  photoCount: number;
  hydrated: boolean;
}

const CartContext = createContext<CartContextType | null>(null);

const STORAGE_KEY = "fotonatrip_cart";

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);

  // Hydrate from localStorage on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        setItems(JSON.parse(stored));
      }
    } catch {}
    setHydrated(true);
  }, []);

  // Persist to localStorage on change
  useEffect(() => {
    if (hydrated) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    }
  }, [items, hydrated]);

  const addItem = useCallback((item: CartItem) => {
    setItems((prev) => {
      if (prev.some((i) => i.photo_id === item.photo_id)) return prev;
      if (prev.some((i) => i.is_package && i.event_id === item.event_id && i.package_photo_ids?.includes(item.photo_id))) return prev;
      trackCart("add", item.event_id, item.photo_id, item.price_cents);
      return [...prev, item];
    });
  }, []);

  const addPackage = useCallback((pkg: CartItem) => {
    setItems((prev) => {
      const filtered = prev.filter((i) => i.event_id !== pkg.event_id);
      trackCart("add_package", pkg.event_id, undefined, pkg.price_cents);
      return [...filtered, { ...pkg, is_package: true }];
    });
  }, []);

  const removeItem = useCallback((photo_id: string) => {
    setItems((prev) => {
      const item = prev.find((i) => i.photo_id === photo_id);
      if (item) trackCart("remove", item.event_id, item.is_package ? undefined : item.photo_id, item.price_cents);
      return prev.filter((i) => i.photo_id !== photo_id);
    });
  }, []);

  const clearCart = useCallback(() => {
    trackCart("clear");
    setItems([]);
  }, []);

  const isInCart = useCallback(
    (photo_id: string) => items.some((i) =>
      i.photo_id === photo_id ||
      (i.is_package && i.package_photo_ids?.includes(photo_id))
    ),
    [items]
  );

  const isPackageInCart = useCallback(
    (event_id: string) => items.some((i) => i.is_package && i.event_id === event_id),
    [items]
  );

  const totalCents = items.reduce((sum, item) => sum + item.price_cents, 0);
  const count = items.length;
  const photoCount = items.reduce((sum, item) =>
    sum + (item.is_package ? (item.package_photo_count || 0) : 1), 0
  );

  return (
    <CartContext.Provider
      value={{ items, addItem, addPackage, removeItem, clearCart, isInCart, isPackageInCart, totalCents, count, photoCount, hydrated }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
}

export function formatPrice(cents: number): string {
  return `R$ ${(cents / 100).toFixed(2).replace(".", ",")}`;
}
