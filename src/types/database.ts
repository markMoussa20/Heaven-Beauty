export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      countries: {
        Row: Country;
        Insert: Partial<Country>;
        Update: Partial<Country>;
      };
      categories: {
        Row: Category;
        Insert: Partial<Category>;
        Update: Partial<Category>;
      };
      products: {
        Row: Product;
        Insert: Partial<Product>;
        Update: Partial<Product>;
      };
      product_categories: {
        Row: ProductCategory;
        Insert: Partial<ProductCategory>;
        Update: Partial<ProductCategory>;
      };
      product_images: {
        Row: ProductImage;
        Insert: Partial<ProductImage>;
        Update: Partial<ProductImage>;
      };
      country_items: {
        Row: CountryItem;
        Insert: Partial<CountryItem>;
        Update: Partial<CountryItem>;
      };
      shipping_zones: {
        Row: ShippingZone;
        Insert: Partial<ShippingZone>;
        Update: Partial<ShippingZone>;
      };
      customers: {
        Row: Customer;
        Insert: Partial<Customer>;
        Update: Partial<Customer>;
      };
      orders: {
        Row: Order;
        Insert: Partial<Order>;
        Update: Partial<Order>;
      };
      order_items: {
        Row: OrderItem;
        Insert: Partial<OrderItem>;
        Update: Partial<OrderItem>;
      };
      admin_users: {
        Row: AdminUser;
        Insert: Partial<AdminUser>;
        Update: Partial<AdminUser>;
      };
      site_content: {
        Row: SiteContent;
        Insert: Partial<SiteContent>;
        Update: Partial<SiteContent>;
      };
      footer_links: {
        Row: FooterLink;
        Insert: Partial<FooterLink>;
        Update: Partial<FooterLink>;
      };
      public_pages: {
        Row: PublicPage;
        Insert: Partial<PublicPage>;
        Update: Partial<PublicPage>;
      };
      public_page_faq_items: {
        Row: PublicPageFaqItem;
        Insert: Partial<PublicPageFaqItem>;
        Update: Partial<PublicPageFaqItem>;
      };
      order_notification_settings: {
        Row: OrderNotificationSettings;
        Insert: Partial<OrderNotificationSettings>;
        Update: Partial<OrderNotificationSettings>;
      };
      order_notification_recipients: {
        Row: OrderNotificationRecipient;
        Insert: Partial<OrderNotificationRecipient>;
        Update: Partial<OrderNotificationRecipient>;
      };
      order_notification_templates: {
        Row: OrderNotificationTemplate;
        Insert: Partial<OrderNotificationTemplate>;
        Update: Partial<OrderNotificationTemplate>;
      };
      order_notification_logs: {
        Row: OrderNotificationLog;
        Insert: Partial<OrderNotificationLog>;
        Update: Partial<OrderNotificationLog>;
      };
      wakilni_sync_logs: {
        Row: WakilniSyncLog;
        Insert: Partial<WakilniSyncLog>;
        Update: Partial<WakilniSyncLog>;
      };
      wakilni_webhook_events: {
        Row: WakilniWebhookEvent;
        Insert: Partial<WakilniWebhookEvent>;
        Update: Partial<WakilniWebhookEvent>;
      };
      wakilni_country_settings: {
        Row: WakilniCountrySettings;
        Insert: Partial<WakilniCountrySettings>;
        Update: Partial<WakilniCountrySettings>;
      };
      exchange_rates: {
        Row: ExchangeRate;
        Insert: Partial<ExchangeRate>;
        Update: Partial<ExchangeRate>;
      };
      promo_banners: {
        Row: PromoBanner;
        Insert: Partial<PromoBanner>;
        Update: Partial<PromoBanner>;
      };
      promo_banner_countries: {
        Row: PromoBannerCountry;
        Insert: PromoBannerCountry;
        Update: Partial<PromoBannerCountry>;
      };
      discounts: {
        Row: Discount;
        Insert: Partial<Discount>;
        Update: Partial<Discount>;
      };
      discount_categories: {
        Row: DiscountCategory;
        Insert: DiscountCategory;
        Update: Partial<DiscountCategory>;
      };
      discount_items: {
        Row: DiscountItem;
        Insert: DiscountItem;
        Update: Partial<DiscountItem>;
      };
    };
    Views: Record<string, never>;
    Functions: {
      place_order: {
        Args: {
          p_country_id: string;
          p_items: Json;
          p_shipping_zone_id: string | null;
          p_phone: string;
          p_email: string;
          p_first_name: string;
          p_last_name: string;
          p_address: string;
          p_apartment: string;
          p_city: string;
          p_postal_code: string;
          p_notes: string;
          p_idempotency_key: string;
          p_rate_limit_fingerprint: string;
        };
        Returns: Array<{
          order_id: string;
          order_number: string;
          subtotal: number;
          shipping_fee: number;
          total: number;
        }>;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

export type Country = {
  id: string;
  code: string;
  name: string;
  currency_code: string;
  currency_symbol: string;
  iso2?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  domain?: string | null;
  is_active: boolean;
  use_shipping_zones: boolean;
  global_delivery_fee: number | string | null;
  delivery_label?: string | null;
  /** Items subtotal at or above which delivery is free. Null disables it. */
  free_delivery_threshold?: number | string | null;
  price_conversion_enabled?: boolean | null;
  price_conversion_base_currency?: string | null;
  /** IANA timezone used for country-local schedules (promo banners). */
  timezone?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type PromoBanner = {
  id: string;
  name: string;
  message: string;
  cta_label: string | null;
  cta_href: string | null;
  image_url: string | null;
  image_path: string | null;
  background_color: string;
  text_color: string;
  button_background_color: string;
  button_text_color: string;
  /** Wall-clock time, evaluated in each target country's timezone. */
  starts_at: string | null;
  ends_at: string | null;
  all_countries: boolean;
  is_enabled: boolean;
  /** When false, visitors can't close the banner. */
  is_dismissible: boolean;
  priority: number;
  created_at: string | null;
  updated_at: string | null;
};

export type PromoBannerCountry = {
  banner_id: string;
  country_id: string;
};

export type DiscountScope = "country" | "category" | "items";
export type DiscountValueType = "percent" | "amount";

export type Discount = {
  id: string;
  name: string;
  country_id: string;
  scope: DiscountScope;
  value_type: DiscountValueType;
  value: number | string;
  /** Wall-clock time, evaluated in the discount country's timezone. */
  starts_at: string | null;
  ends_at: string | null;
  is_enabled: boolean;
  created_at: string | null;
  updated_at: string | null;
};

export type DiscountCategory = {
  discount_id: string;
  category_id: string;
};

export type DiscountItem = {
  discount_id: string;
  country_item_id: string;
};

/** A country item's current price as computed by public.country_item_prices. */
export type ItemPricing = {
  originalPrice: number;
  finalPrice: number;
  discountType: DiscountValueType | null;
  discountValue: number | null;
  /** Per-unit saving. */
  discountAmount: number;
};

export type Category = {
  id: string;
  name: string;
  slug?: string | null;
  parent_id?: string | null;
  image_url?: string | null;
  image_path?: string | null;
  sort_order?: number | null;
  is_active?: boolean | null;
  created_at?: string | null;
};

export type Product = {
  id: string;
  name: string;
  slug?: string | null;
  short_description?: string | null;
  description?: string | null;
  ingredients?: string | null;
  brand?: string | null;
  base_sku?: string | null;
  main_image_url?: string | null;
  main_image_path?: string | null;
  gallery_image_paths?: string[] | null;
  is_active: boolean;
  created_at?: string | null;
  updated_at?: string | null;
};

export type ProductWithImages = Product & {
  product_images?: ProductImage[] | null;
  product_categories?: Array<{
    categories: Category | null;
  }> | null;
};

export type ProductCategory = {
  id: string;
  product_id: string;
  category_id: string;
};

export type ProductImage = {
  id: string;
  product_id: string;
  storage_path: string;
  alt_text?: string | null;
  sort_order?: number | null;
  is_primary?: boolean | null;
  created_at?: string | null;
};

export type CountryItem = {
  id: string;
  country_id: string;
  product_id: string;
  country_sku?: string | null;
  price: number | string;
  sale_price: number | string | null;
  is_visible: boolean;
  is_featured?: boolean | null;
  show_in_home_shop_popup?: boolean | null;
  /** Manual out-of-stock switch; missing until migration 202612030001 runs. */
  is_out_of_stock?: boolean | null;
  stock_quantity?: number | null;
  sort_order?: number | null;
  sku?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type ShippingZone = {
  id: string;
  country_id: string;
  name: string;
  code?: string | null;
  fee: number | string;
  is_active?: boolean | null;
  sort_order?: number | null;
};

export type Customer = {
  id: string;
  email?: string | null;
  phone?: string | null;
  full_name?: string | null;
  country_id?: string | null;
  created_at?: string | null;
};

export type Order = {
  id: string;
  idempotency_key?: string | null;
  order_number?: string | null;
  customer_id?: string | null;
  country_id: string;
  currency_code?: string | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  customer_email?: string | null;
  address?: string | null;
  address_line?: string | null;
  apartment?: string | null;
  city?: string | null;
  postal_code?: string | null;
  shipping_area?: string | null;
  shipping_area_name?: string | null;
  shipping_fee?: number | string | null;
  subtotal?: number | string | null;
  total?: number | string | null;
  /** Total saved by discounts on this order (subtotal is already after discounts). */
  discount_total?: number | string | null;
  status?: string | null;
  notes?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  wakilni_bulk_id?: number | null;
  wakilni_order_id?: number | null;
  wakilni_tracking_id?: string | null;
  wakilni_tracking_url?: string | null;
  wakilni_status?: string | null;
  wakilni_status_code?: number | null;
  wakilni_sync_status?: string | null;
  wakilni_last_error?: string | null;
  wakilni_last_attempt_at?: string | null;
  wakilni_submitted_at?: string | null;
  wakilni_updated_at?: string | null;
  wakilni_tracking_notified_at?: string | null;
  public_tracking_token?: string | null;
  /** 'COD' or 'CARD' (migration 202612080001). */
  payment_method?: string | null;
  /** not_required | awaiting_payment | paid | failed */
  payment_status?: string | null;
  /** areeba/Cybersource transaction id once verified. */
  payment_reference?: string | null;
  payment_details?: Record<string, unknown> | null;
  paid_at?: string | null;
};

export type WakilniSyncLog = {
  id: string;
  order_id: string;
  status: string;
  message?: string | null;
  response?: Json | null;
  created_at?: string | null;
};

export type WakilniWebhookEvent = {
  id: string;
  event_id: string;
  order_id?: string | null;
  topic: string;
  country_code?: string | null;
  delivery_id?: string | null;
  attempt_number?: number | null;
  payload: Json;
  created_at?: string | null;
};

export type WakilniCountrySettings = {
  id: string;
  country_id: string;
  enabled: boolean;
  base_url?: string | null;
  pickup_location_id?: number | null;
  pickup_longitude?: number | string | null;
  pickup_latitude?: number | string | null;
  pickup_floor?: number | null;
  pickup_area?: string | null;
  currency_id?: number | null;
  cash_collection_type_id?: number | null;
  package_type_id?: number | null;
  default_receiver_gender?: number | null;
  express?: boolean | null;
  api_key_secret_id?: string | null;
  api_secret_secret_id?: string | null;
  webhook_secret_id?: string | null;
  last_test_status?: string | null;
  last_test_message?: string | null;
  last_tested_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type AreebaCountrySettings = {
  id: string;
  country_id: string;
  enabled: boolean;
  environment: "test" | "live";
  merchant_id?: string | null;
  key_id?: string | null;
  secret_key_secret_id?: string | null;
  last_test_status?: string | null;
  last_test_message?: string | null;
  last_tested_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type PaymentAttempt = {
  id: string;
  created_at: string;
  order_id?: string | null;
  order_number?: string | null;
  country_code?: string | null;
  provider: string;
  environment?: string | null;
  event: string;
  outcome: "ok" | "declined" | "error" | "info";
  http_status?: number | null;
  duration_ms?: number | null;
  transaction_id?: string | null;
  amount?: number | string | null;
  currency?: string | null;
  message?: string | null;
  request?: unknown;
  response?: unknown;
};

export type OrderItem = {
  id: string;
  order_id: string;
  country_item_id: string;
  product_id?: string | null;
  product_name?: string | null;
  quantity: number;
  unit_price: number | string;
  total?: number | string | null;
  /** Price before discounts; null on orders placed before discounts existed. */
  original_unit_price?: number | string | null;
  discount_id?: string | null;
  discount_name?: string | null;
  /** Per-unit saving. */
  discount_amount?: number | string | null;
  /** Bundles only: what was in it, [{ part, productId, product, quantity }]. */
  bundle_selection?: unknown;
  /** Chosen colour, a { id, name, hex } snapshot; null for products without colours. */
  color?: unknown;
};

export type ProductColorRow = {
  id: string;
  product_id: string;
  name: string;
  hex: string;
  sort_order: number;
};

export type AdminUser = {
  id: string;
  user_id?: string | null;
  email?: string | null;
  /** Derived from Supabase Auth user metadata; not stored in admin_users. */
  full_name?: string | null;
  created_at?: string | null;
};

export type SiteContent = {
  id: string;
  key: string;
  title?: string | null;
  subtitle?: string | null;
  body?: string | null;
  cta_label?: string | null;
  cta_href?: string | null;
  image_url?: string | null;
  image_alt?: string | null;
  secondary_image_url?: string | null;
  secondary_image_alt?: string | null;
  gallery_image_urls?: string[] | null;
  marquee_text?: string | null;
  sort_order?: number | null;
  is_active?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type FooterLink = {
  id: string;
  group_key: string;
  label: string;
  href: string;
  sort_order?: number | null;
  is_active?: boolean | null;
  is_external?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type PublicPage = {
  id: string;
  slug: string;
  title: string;
  subtitle?: string | null;
  body?: string | null;
  cta_label?: string | null;
  cta_href?: string | null;
  image_url?: string | null;
  image_alt?: string | null;
  secondary_image_url?: string | null;
  secondary_image_alt?: string | null;
  sort_order?: number | null;
  is_active?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type PublicPageFaqItem = {
  id: string;
  page_slug: string;
  group_title?: string | null;
  question: string;
  answer: string;
  sort_order?: number | null;
  is_active?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type OrderNotificationSettings = {
  id: string;
  key: string;
  is_active?: boolean | null;
  customer_email_enabled?: boolean | null;
  internal_email_enabled?: boolean | null;
  sms_enabled?: boolean | null;
  sender_name?: string | null;
  sender_email?: string | null;
  reply_to_email?: string | null;
  smtp_username?: string | null;
  smtp_password?: string | null;
  /** @deprecated Kept temporarily for settings created before the SMTP migration. */
  gmail_user?: string | null;
  /** @deprecated Kept temporarily for settings created before the SMTP migration. */
  gmail_app_password?: string | null;
  smtp_host?: string | null;
  smtp_port?: number | string | null;
  smtp_secure?: boolean | null;
  callmebot_api_key?: string | null;
  callmebot_phone?: string | null;
  callmebot_endpoint_template?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type OrderNotificationRecipient = {
  id: string;
  name?: string | null;
  email: string;
  is_active?: boolean | null;
  receive_order_email?: boolean | null;
  sort_order?: number | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type OrderNotificationTemplate = {
  id: string;
  key: string;
  subject?: string | null;
  body?: string | null;
  is_active?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type OrderNotificationLog = {
  id: string;
  order_id?: string | null;
  channel: string;
  recipient?: string | null;
  status: string;
  message?: string | null;
  created_at?: string | null;
};

export type ExchangeRate = {
  id: string;
  base_currency?: string | null;
  target_currency?: string | null;
  base_currency_code?: string | null;
  target_currency_code?: string | null;
  rate: number | string;
  source?: string | null;
  rate_date?: string | null;
  created_at?: string | null;
};

export type CountryItemWithProduct = CountryItem & {
  products: ProductWithImages;
  countries: Country;
  /** Attached by withPricing(); absent when prices could not be loaded. */
  pricing?: ItemPricing;
  /** True when the product has colours the shopper must pick. */
  hasColors?: boolean;
  /** Set when the product is a bundle; hasChoices: it has choice parts; needsInput: the shopper must open its page (choices or colours). */
  bundle?: { hasChoices: boolean; needsInput: boolean };
  /** True when every colour of the product, or of one of its fixed bundle items, is sold out in this country. */
  colorsSoldOut?: boolean;
};
