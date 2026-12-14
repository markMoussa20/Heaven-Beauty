"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  isValidStoredCartLine,
  repriceCartItems,
  summarizeCart,
  type CartPrice,
} from "@/lib/cart/pricing";
import { bundleLineKey, type BundlePick } from "@/lib/bundles/rules";
import { MAX_LINE_QUANTITY } from "@/lib/checkout/schema";

const CART_STORAGE_KEY = "heaven-beauty-cart";

export type CartItem = {
  countryItemId: string;
  productId: string;
  name: string;
  imageUrl?: string | null;
  unitPrice: number;
  /** Price before discounts; missing on carts saved before discounts existed. */
  originalUnitPrice?: number;
  currencyCode: string;
  currencySymbol: string;
  countryCode: string;
  quantity: number;
  /** Set for bundles: the shopper's picks (choice parts and fixed items with colours). */
  bundlePicks?: BundlePick[];
  /** Everything in the bundle, by name, for the cart and checkout summary. */
  bundleContents?: Array<{ product: string; color?: string; quantity: number }>;
  /** Set when the product has colours: the one the shopper chose. */
  colorId?: string;
  colorName?: string;
  colorHex?: string;
  /** Line identity: the country item, plus the picks for a bundle and the colour. */
  lineKey?: string;
};

/** A line's identity. Lines saved before bundles existed have no lineKey. */
export function lineKeyOf(item: Pick<CartItem, "countryItemId" | "lineKey">) {
  return item.lineKey ?? item.countryItemId;
}

type CartContextValue = {
  items: CartItem[];
  count: number;
  hydrated: boolean;
  isCartOpen: boolean;
  subtotal: number;
  /** Subtotal at original prices. */
  originalSubtotal: number;
  discountTotal: number;
  /** Applies current server prices; returns true when a paid price changed. */
  repriceItems: (prices: Record<string, CartPrice>) => boolean;
  addItem: (item: Omit<CartItem, "quantity">, quantity?: number) => void;
  closeCart: () => void;
  openCart: () => void;
  updateQuantity: (lineKey: string, quantity: number) => void;
  removeItem: (lineKey: string) => void;
  clearCart: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);

const serverCartFallback: CartContextValue = {
  items: [],
  count: 0,
  hydrated: false,
  isCartOpen: false,
  subtotal: 0,
  originalSubtotal: 0,
  discountTotal: 0,
  repriceItems: () => false,
  addItem: () => undefined,
  closeCart: () => undefined,
  openCart: () => undefined,
  updateQuantity: () => undefined,
  removeItem: () => undefined,
  clearCart: () => undefined,
};

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [cartVersion, setCartVersion] = useState(0);
  const [isCartOpen, setIsCartOpen] = useState(false);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setItems(readStoredCart());
      setHydrated(true);
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, []);

  useEffect(() => {
    if (!hydrated) {
      return;
    }

    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
  }, [cartVersion, hydrated, items]);

  const addItem = useCallback(
    (item: Omit<CartItem, "quantity">, quantity = 1) => {
      const key = bundleLineKey(item.countryItemId, item.bundlePicks, item.colorId);
      setItems((currentItems) => {
        const sameCountryItems = currentItems.filter(
          (currentItem) => currentItem.countryCode === item.countryCode,
        );
        const existingItem = sameCountryItems.find((currentItem) => lineKeyOf(currentItem) === key);

        if (existingItem) {
          return sameCountryItems.map((currentItem) =>
            lineKeyOf(currentItem) === key
              ? {
                  ...currentItem,
                  quantity: capQuantity(currentItem.quantity + quantity),
                  unitPrice: item.unitPrice,
                  originalUnitPrice: item.originalUnitPrice,
                }
              : currentItem,
          );
        }

        return [...sameCountryItems, { ...item, lineKey: key, quantity: capQuantity(quantity) }];
      });
      setCartVersion((version) => version + 1);
    },
    [],
  );

  const updateQuantity = useCallback((lineKey: string, quantity: number) => {
    setItems((currentItems) =>
      currentItems
        .map((item) =>
          lineKeyOf(item) === lineKey
            ? { ...item, quantity: Math.min(MAX_LINE_QUANTITY, Math.max(0, quantity)) }
            : item,
        )
        .filter((item) => item.quantity > 0),
    );
    setCartVersion((version) => version + 1);
  }, []);

  const removeItem = useCallback((lineKey: string) => {
    setItems((currentItems) =>
      currentItems.filter((item) => lineKeyOf(item) !== lineKey),
    );
    setCartVersion((version) => version + 1);
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
    window.localStorage.removeItem(CART_STORAGE_KEY);
    setCartVersion((version) => version + 1);
  }, []);

  const openCart = useCallback(() => {
    setIsCartOpen(true);
  }, []);

  const closeCart = useCallback(() => {
    setIsCartOpen(false);
  }, []);

  const repriceItems = useCallback(
    (prices: Record<string, CartPrice>) => {
      // The return value reports against the last rendered cart; the write
      // re-prices whatever the cart holds when React applies it, so a quantity
      // change in the same tick is never overwritten.
      const { changed, items: repriced } = repriceCartItems(items, prices);
      if (repriced !== items) {
        setItems((current) => repriceCartItems(current, prices).items);
        setCartVersion((version) => version + 1);
      }
      return changed;
    },
    [items],
  );

  const value = useMemo<CartContextValue>(() => {
    const { subtotal, originalSubtotal, discountTotal } = summarizeCart(items);
    const count = items.reduce((sum, item) => sum + item.quantity, 0);

    return {
      items,
      count,
      hydrated,
      isCartOpen,
      subtotal,
      originalSubtotal,
      discountTotal,
      addItem,
      closeCart,
      openCart,
      updateQuantity,
      removeItem,
      repriceItems,
      clearCart,
    };
  }, [
    addItem,
    clearCart,
    closeCart,
    hydrated,
    isCartOpen,
    items,
    openCart,
    removeItem,
    repriceItems,
    updateQuantity,
  ]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

function readStoredCart() {
  if (typeof window === "undefined") {
    return [];
  }

  const storedCart = window.localStorage.getItem(CART_STORAGE_KEY);
  if (!storedCart) {
    return [];
  }

  try {
    const parsed = JSON.parse(storedCart) as unknown[];
    return (parsed.filter(isValidStoredCartLine) as CartItem[]).map((item) => ({
      ...item,
      quantity: capQuantity(Math.floor(Number(item.quantity))),
    }));
  } catch {
    window.localStorage.removeItem(CART_STORAGE_KEY);
    return [];
  }
}

export function useCart() {
  const context = useContext(CartContext);

  if (!context) {
    if (typeof window === "undefined") {
      return serverCartFallback;
    }

    throw new Error("useCart must be used inside CartProvider.");
  }

  return context;
}

/** Keeps a line within what checkout accepts, so the cart never holds an order it cannot place. */
function capQuantity(quantity: number) {
  return Math.min(MAX_LINE_QUANTITY, Math.max(1, quantity));
}
