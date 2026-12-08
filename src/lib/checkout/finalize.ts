import "server-only";

import { notifyOrderCreated } from "@/lib/order-notifications";
import { createAdminClient } from "@/lib/supabase/admin";
import { submitOrderToWakilni } from "@/lib/wakilni/orders";

/**
 * What happens once an order is real: staff/customer notifications and the
 * Wakilni delivery. Cash-on-delivery orders get here straight from checkout;
 * card orders only after their payment was verified (or the shopper switched
 * to cash on delivery). Failures are logged, never thrown: the order itself is
 * already committed and admins can retry Wakilni from the order page.
 */
export async function finalizeOrder(orderId: string) {
  const supabase = createAdminClient();
  const [{ data: order }, { data: orderItems }] = await Promise.all([
    supabase.from("orders").select("*, countries(currency_code,currency_symbol)").eq("id", orderId).single(),
    supabase.from("order_items").select("*").eq("order_id", orderId),
  ]);

  if (!order || !orderItems) {
    console.error("Order committed but notification payload could not be loaded", { orderId });
    return null;
  }

  try {
    await notifyOrderCreated({ order, items: orderItems });
  } catch (notificationError) {
    console.error("Post-commit order notification failed", notificationError);
  }
  try {
    await submitOrderToWakilni(orderId);
  } catch (wakilniError) {
    // The local checkout is already committed. Keep the customer success
    // response and expose the retryable integration failure to admins.
    console.error("Post-commit Wakilni submission failed", wakilniError);
  }
  return order;
}
