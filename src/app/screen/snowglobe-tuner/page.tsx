import { notFound } from "next/navigation";
import { SnowGlobeTuner } from "./SnowGlobeTuner";

// A workbench for the Snow Globe page, like Glitter's: the real component
// with every dial on it live. Development only.
export default function SnowGlobeTunerPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <SnowGlobeTuner />;
}
