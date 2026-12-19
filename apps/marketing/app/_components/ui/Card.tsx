import { cn } from "../../_lib/cn";

type CardProps = {
  children: React.ReactNode;
  className?: string;
  id?: string;
  as?: "article" | "div";
};

export default function Card({ children, className, id, as = "article" }: CardProps) {
  if (as === "div") {
    return <div id={id} className={cn("tg-card", className)}>{children}</div>;
  }

  return <article id={id} className={cn("tg-card", className)}>{children}</article>;
}
