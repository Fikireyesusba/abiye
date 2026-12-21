import { redirect } from "next/navigation";

/** Start work moved to Home (the big round button on the map). Old links land there. */
export default function DutyPage() {
  redirect("/courier");
}
