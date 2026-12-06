import { ProtectedRoute } from "@/components/ProtectedRoute";
import { CompositionStudio } from "@/components/composition/CompositionStudio";

export default function StudioPage() {
  return <ProtectedRoute><CompositionStudio /></ProtectedRoute>;
}
