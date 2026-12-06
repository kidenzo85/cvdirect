import type { Metadata } from "next";
import { AdminDashboard } from "@/components/admin/admin-dashboard";

export const metadata: Metadata = {
  title: "Admin Back-Office — CVDirect & Commerce",
  description:
    "Console d'administration plateforme : abonnements, clients, paiements My-CoolPay & PayPal, IA DeepSeek/Groq et tâches planifiées.",
};

export default function AdminPage() {
  return <AdminDashboard />;
}
