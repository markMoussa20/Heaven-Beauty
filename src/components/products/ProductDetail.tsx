"use client";

import { Minus, Plus, Share2 } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { useCart } from "@/components/cart/CartProvider";
import { trackMetaEvent } from "@/lib/analytics/meta-pixel";
import { toTikTokContents, trackTikTokEvent } from "@/lib/analytics/tiktok-pixel";
import { MAX_LINE_QUANTITY } from "@/lib/checkout/schema";
import { formatPrice, getItemPricing } from "@/lib/pricing";
import { isSoldOut } from "@/lib/stock";
import type { CountryItemWithProduct } from "@/types/database";

export function ProductDetail({
  imageUrls,
  item,
}: {
  imageUrls: string[];
  item: CountryItemWithProduct;
}) {
  const [activeImage, setActiveImage] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const { addItem, openCart } = useCart();
  const product = item.products;
  const country = item.countries;
  const pricing = getItemPricing(item, country.currency_symbol);
  const price = pricing.final;
  const showCurrencyCode =
    country.currency_symbol.trim().toUpperCase() !==
    country.currency_code.trim().toUpperCase();
  const imageUrl = imageUrls[activeImage] ?? null;
  const soldOut = isSoldOut(item);

  const viewContentSentRef = useRef<string | null>(null);

  useEffect(() => {
    if (viewContentSentRef.current === product.id) {
      return;
    }

    viewContentSentRef.current = product.id;
    trackMetaEvent("ViewContent", {
      content_ids: [product.id],
      content_name: product.name,
      content_type: "product",
      currency: country.currency_code,
      value: price,
    });
    trackTikTokEvent("ViewContent", {
      contents: toTikTokContents([
        { productId: product.id, name: product.name, quantity: 1, unitPrice: price },
      ]),
      currency: country.currency_code,
      value: price,
    });
  }, [country.currency_code, price, product.id, product.name]);

  const addToCart = () => {
    if (soldOut) return;
    addItem(
      {
        countryItemId: item.id,
        productId: product.id,
        name: product.name,
        imageUrl,
        unitPrice: price,
        originalUnitPrice: pricing.original,
        currencyCode: country.currency_code,
        currencySymbol: country.currency_symbol,
        countryCode: country.code,
      },
      quantity,
    );
    trackMetaEvent("AddToCart", {
      content_ids: [product.id],
      content_name: product.name,
      content_type: "product",
      contents: [{ id: product.id, item_price: price, quantity }],
      currency: country.currency_code,
      value: price * quantity,
    });
    trackTikTokEvent("AddToCart", {
      contents: toTikTokContents([
        { productId: product.id, name: product.name, quantity, unitPrice: price },
      ]),
      currency: country.currency_code,
      value: price * quantity,
    });
    openCart();
  };

  const shareProduct = async () => {
    if (navigator.share) {
      await navigator.share({ title: product.name, url: window.location.href });
      return;
    }

    await navigator.clipboard?.writeText(window.location.href);
  };

  return (
    <section className="mx-auto grid w-full max-w-7xl gap-8 px-5 py-6 sm:px-8 sm:py-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(340px,.9fr)] lg:gap-16 lg:px-10 lg:py-20">
      <div className="min-w-0">
        <div className="relative aspect-square bg-white">
          {imageUrl ? (
            <Image
              alt={product.name}
              className="object-contain"
              fill
              priority
              sizes="(min-width: 1024px) 55vw, 100vw"
              src={imageUrl}
            />
          ) : (
            <div className="grid h-full place-items-center px-8 text-center text-[#6c93c4]">
              Product image coming soon
            </div>
          )}
        </div>
        {imageUrls.length > 1 ? (
          <div className="mt-4 flex gap-3">
            {imageUrls.map((url, index) => (
              <button
                aria-label={`Show image ${index + 1} for ${product.name}`}
                className={`h-16 w-16 overflow-hidden border ${
                  activeImage === index
                    ? "border-[#6c93c4]"
                    : "border-transparent opacity-65 hover:opacity-100"
                }`}
                key={url}
                onClick={() => setActiveImage(index)}
                type="button"
              >
                <Image
                  alt=""
                  className="h-full w-full object-cover"
                  height={64}
                  src={url}
                  width={64}
                />
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="flex flex-col justify-center py-3 lg:py-8">
        <h1 className="text-[27px] font-normal leading-[1.2] text-[#6c93c4] sm:text-4xl">
          {product.name}
        </h1>
        <p className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-lg font-normal text-[#6c93c4]">
          {pricing.isDiscounted ? (
            <>
              <span className="sr-only">Original price</span>
              <s className="text-base text-[#6c93c4]/60 line-through">
                {country.currency_symbol}
                {formatPrice(pricing.original)}
              </s>
            </>
          ) : null}
          <span>
            {country.currency_symbol}
            {formatPrice(price)}
            {showCurrencyCode ? (
              <span className="ml-2 text-sm uppercase">{country.currency_code}</span>
            ) : null}
          </span>
          {pricing.badge ? (
            <span className="rounded-[3px] bg-[#d48a8a] px-2 py-0.5 text-sm font-medium text-white">
              {pricing.badge}
            </span>
          ) : null}
          {soldOut ? (
            <span className="rounded-[3px] bg-[#6c93c4] px-2 py-0.5 text-sm font-medium uppercase tracking-[0.12em] text-white">
              Sold out
            </span>
          ) : null}
        </p>
        {product.short_description || product.description ? (
          <p className="mt-7 max-w-xl text-base font-light leading-8 text-[#6c93c4] sm:text-lg sm:leading-9">
            {product.short_description || product.description}
          </p>
        ) : null}
        <div className="mt-10 flex items-center gap-5">
          <div className="flex h-[52px] items-center border-b border-[#6c93c4]/55">
            <button
              aria-label="Decrease quantity"
              className="grid h-full w-11 place-items-center text-[#6c93c4] disabled:opacity-35"
              disabled={soldOut || quantity === 1}
              onClick={() => setQuantity((value) => Math.max(1, value - 1))}
              type="button"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="grid h-full w-10 place-items-center text-base text-[#6c93c4]">
              {quantity}
            </span>
            <button
              aria-label="Increase quantity"
              className="grid h-full w-11 place-items-center text-[#6c93c4] disabled:opacity-35"
              disabled={soldOut || quantity >= MAX_LINE_QUANTITY}
              onClick={() => setQuantity((value) => Math.min(MAX_LINE_QUANTITY, value + 1))}
              type="button"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <button
            className="h-[52px] min-w-[190px] bg-[#7d9bc9] px-7 text-sm font-medium text-white transition hover:bg-[#6c93c4] disabled:cursor-not-allowed disabled:bg-[#c9d3e0] disabled:hover:bg-[#c9d3e0]"
            disabled={soldOut}
            onClick={addToCart}
            type="button"
          >
            {soldOut ? "Sold out" : "Add to cart"}
          </button>
        </div>
        <button
          className="mt-9 inline-flex w-fit items-center gap-3 rounded-full border border-[#6c93c4] px-5 py-3 text-sm font-light text-[#6c93c4] transition hover:bg-[#6c93c4] hover:text-white"
          onClick={shareProduct}
          type="button"
        >
          <Share2 className="h-4 w-4" />
          Share
        </button>
        {product.ingredients ? (
          <div className="mt-12 border-t border-[#6c93c4]/30 pt-8">
            <h2 className="text-xl font-normal text-[#6c93c4]">Ingredients</h2>
            <p className="mt-4 max-w-xl whitespace-pre-line text-sm font-light leading-7 text-[#6c93c4] sm:text-base">
              {product.ingredients}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}
