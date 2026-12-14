"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "@/components/ui/IntentPrefetchLink";

import { useCart } from "@/components/cart/CartProvider";
import { trackMetaEvent } from "@/lib/analytics/meta-pixel";
import { toTikTokContents, trackTikTokEvent } from "@/lib/analytics/tiktok-pixel";
import { formatPrice, getItemPricing } from "@/lib/pricing";
import { createClient } from "@/lib/supabase/browser";
import {
  getPrimaryProductImagePath,
  getProductImageUrl,
} from "@/lib/storage/product-images";
import { isSoldOut } from "@/lib/stock";
import type { CountryItemWithProduct } from "@/types/database";
import { ProductCardDecoration, type CardDecoration } from "@/theme/christmas/SantaArt";

type ProductCardProps = {
  /** Optional seasonal overlay on the image corner (aria-hidden, takes no clicks). */
  decoration?: CardDecoration | null;
  item: CountryItemWithProduct;
  variant?: "catalog" | "dialog";
};

export function ProductCard({
  decoration = null,
  item,
  variant = "catalog",
}: ProductCardProps) {
  const product = item.products;
  const country = item.countries;
  const pricing = getItemPricing(item, country.currency_symbol);
  const unitPrice = pricing.final;
  const showCurrencyCode =
    country.currency_symbol.trim().toUpperCase() !==
    country.currency_code.trim().toUpperCase();
  const { addItem, openCart } = useCart();
  const [justAdded, setJustAdded] = useState(false);
  const supabase = createClient();
  const imageUrl = getProductImageUrl(
    supabase,
    getPrimaryProductImagePath(product),
  );
  const productHref = product.slug ? `/product/${encodeURIComponent(product.slug)}` : null;
  const isDialog = variant === "dialog";
  const soldOut = isSoldOut(item) || item.colorsSoldOut === true;

  const handleAddToCart = () => {
    if (soldOut) return;
    addItem({
      countryItemId: item.id,
      productId: product.id,
      name: product.name,
      imageUrl,
      unitPrice,
      originalUnitPrice: pricing.original,
      currencyCode: country.currency_code,
      currencySymbol: country.currency_symbol,
      countryCode: country.code,
    });
    trackMetaEvent("AddToCart", {
      content_ids: [product.id],
      content_name: product.name,
      content_type: "product",
      contents: [{ id: product.id, item_price: unitPrice, quantity: 1 }],
      currency: country.currency_code,
      value: unitPrice,
    });
    trackTikTokEvent("AddToCart", {
      contents: toTikTokContents([
        { productId: product.id, name: product.name, quantity: 1, unitPrice },
      ]),
      currency: country.currency_code,
      value: unitPrice,
    });
    openCart();
    setJustAdded(true);
    window.setTimeout(() => setJustAdded(false), 1200);
  };

  return (
    <article
      className={`group flex flex-col text-hb-accent ${
        decoration ? "relative " : ""
      }${
        isDialog ? "gap-3" : "gap-4"
      }`}
    >
      {decoration ? <ProductCardDecoration kind={decoration} /> : null}
      <div className="bg-white">
        <div className="relative flex aspect-square items-center justify-center overflow-hidden bg-white">
          {productHref ? <Link aria-label={`View ${product.name}`} className="absolute inset-0 z-[1]" href={productHref} /> : null}
          {soldOut ? (
            <span className="pointer-events-none absolute left-3 top-3 z-[2] rounded-[3px] bg-hb-accent px-2 py-1 text-[10px] font-medium uppercase tracking-[0.14em] text-white sm:text-xs">
              Sold out
            </span>
          ) : null}
          {imageUrl ? (
            <Image
              alt={product.name}
              className={`object-cover transition duration-700 group-hover:scale-105 ${
                soldOut ? "opacity-60" : ""
              }`}
              fill
              sizes={isDialog ? "220px" : "(min-width: 1024px) 33vw, 50vw"}
              src={imageUrl}
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center bg-white px-8 text-center">
              <span className="text-xs font-medium uppercase tracking-[0.24em] text-hb-accent">
                Heaven Beauty
              </span>
              <span className="mt-8 flex h-28 w-24 rotate-[-28deg] items-end justify-center rounded-[2rem] border border-hb-bg bg-hb-card-tint pb-4">
                <span className="h-16 w-14 rounded-[1.5rem] bg-[#d48a8a]/70" />
              </span>
              <span className="mt-7 text-sm font-light text-hb-accent">
                Product image coming soon
              </span>
            </div>
          )}
        </div>
        <div
          className={
            isDialog
              ? "px-4 pb-4 pt-3"
              : "px-3 pb-4 pt-3 sm:px-7 sm:pb-7 sm:pt-4"
          }
        >
          <div className="min-h-0 sm:min-h-14">
            {productHref ? (
              <Link
                className={`line-clamp-2 font-normal text-hb-accent transition hover:opacity-70 ${
                  isDialog
                    ? "text-base leading-6"
                    : "text-sm leading-5 sm:text-lg sm:leading-7"
                }`}
                href={productHref}
              >
                {product.name}
              </Link>
            ) : (
              <h3
                className={`line-clamp-2 font-normal text-hb-accent ${
                  isDialog
                    ? "text-base leading-6"
                    : "text-sm leading-5 sm:text-lg sm:leading-7"
                }`}
              >
                {product.name}
              </h3>
            )}
          </div>
          <div className="mt-2">
            <p
              className={`flex flex-wrap items-center gap-x-2 gap-y-1 font-normal text-hb-accent ${
                isDialog ? "text-sm" : "text-xs sm:text-sm"
              }`}
            >
              {pricing.isDiscounted ? (
                <>
                  <span className="sr-only">Original price</span>
                  <s className="text-hb-accent/60 line-through">
                    {country.currency_symbol}
                    {formatPrice(pricing.original)}
                  </s>
                </>
              ) : null}
              <span>
                {country.currency_symbol}
                {formatPrice(pricing.final)}
                {showCurrencyCode ? (
                  <span className={`ml-1 uppercase ${isDialog ? "text-xs" : "text-[10px] sm:text-xs"}`}>
                    {country.currency_code}
                  </span>
                ) : null}
              </span>
              {pricing.badge ? (
                <span className="rounded-[3px] bg-[#d48a8a] px-1.5 py-0.5 text-[10px] font-medium text-white sm:text-xs">
                  {pricing.badge}
                </span>
              ) : null}
            </p>
          </div>
        </div>
      </div>
      {(item.hasColors || item.bundle?.needsInput) && productHref && !soldOut ? (
        // A product with colours, or a bundle with something to pick, is added from its page.
        <Link
          className={`grid w-full place-items-center rounded-[3px] bg-hb-btn px-5 text-center font-normal text-white transition duration-300 hover:bg-hb-btn-hover ${
            isDialog ? "min-h-12 py-3 text-base" : "min-h-12 py-3 text-sm sm:min-h-14 sm:py-4 sm:text-base"
          }`}
          href={productHref}
        >
          {item.bundle ? "Choose items" : "Choose a colour"}
        </Link>
      ) : (
        <button
          className={`w-full rounded-[3px] bg-hb-btn px-5 font-normal text-white transition duration-300 hover:bg-hb-btn-hover disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:hover:bg-zinc-300 ${
            isDialog
              ? "min-h-12 py-3 text-base"
              : "min-h-12 py-3 text-sm sm:min-h-14 sm:py-4 sm:text-base"
          }`}
          disabled={soldOut}
          onClick={handleAddToCart}
          type="button"
        >
          {soldOut ? "Sold out" : justAdded ? "Added" : "Add to cart"}
        </button>
      )}
    </article>
  );
}
