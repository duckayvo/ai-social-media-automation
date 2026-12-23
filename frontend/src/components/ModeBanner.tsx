import { APP_MODE, MODE_LABEL } from "../lib/api";
const STYLE: Record<string, string> = {
  demo: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100",
  development: "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-100",
  production: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100",
};
export default function ModeBanner() {
  return (
    <div role="status" className={"px-4 py-2 text-center text-sm font-medium " + STYLE[APP_MODE]}>
      {MODE_LABEL[APP_MODE]}
    </div>
  );
}
