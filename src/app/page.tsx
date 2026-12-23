import { redirect } from "next/navigation";
import { Chat } from "@/components/chat/chat";
import { Header } from "@/components/header";
import { loadMessages } from "@/genie/history";
import { currentUser } from "@/lib/session";
import { getCart } from "@/services/cart";

export default async function Home() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const [messages, cart] = await Promise.all([loadMessages(user), getCart(user)]);
  return (
    <>
      <Header />
      <Chat initialMessages={messages} initialCart={cart} name={user.name} />
    </>
  );
}
