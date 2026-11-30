import { GiftRulesManager } from "@/components/admin/GiftRulesManager";
import { GiftsManager } from "@/components/admin/GiftsManager";

export default function AdminGiftsPage() {
  return (
    <div className="space-y-10">
      <GiftRulesManager />
      <GiftsManager />
    </div>
  );
}
