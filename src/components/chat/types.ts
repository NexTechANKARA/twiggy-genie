export type Item = { dish_id: string; name: string; quantity: number; price: number };
export type Cart = {
  restaurant: { restaurant_id: string; name: string } | null;
  items: Item[];
  total: number;
  avoiding: string[];
  warnings: string[];
};
export type Preview = Cart & { address: string; eta_minutes: number; confirmation_id: string };
export type Order = {
  order_id: string;
  status: string;
  timeline: { status: string; at: string }[];
  restaurant: string;
  items: Item[];
  total: number;
  address: string;
};
export type ToolError = { code: string; message: string; total?: number };

export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
