import Image from "next/image";
import { cn } from "@/lib/utils";
import { departmentLook } from "@/lib/catalog/department-look";

/** Square product image, or a branded placeholder when no image is uploaded yet. */
export function ProductImage({
  src,
  alt,
  department,
  sizes,
  priority,
  className,
}: {
  src: string | null;
  alt: string;
  department: string;
  sizes: string;
  priority?: boolean;
  className?: string;
}) {
  const dept = departmentLook(department);
  const Icon = dept.icon;
  return (
    <div className={cn("relative aspect-square overflow-hidden bg-muted", className)}>
      {src ? (
        <Image src={src} alt={alt} fill sizes={sizes} priority={priority} className="object-cover" />
      ) : (
        <div className={cn("flex size-full items-center justify-center bg-gradient-to-br", dept.gradient)} role="img" aria-label={alt}>
          <Icon className="size-1/4 opacity-70" aria-hidden />
        </div>
      )}
    </div>
  );
}
