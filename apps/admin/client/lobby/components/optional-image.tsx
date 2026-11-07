"use client";

import Image, { type ImageProps } from "next/image";
import { useState } from "react";

/** Decorative lobby artwork from the runtime catalogue (Blob `site/runtime/lobby`, docs/storage/BLOB-NEON.md).
 * A missing object renders nothing: never a broken picture or its alt text. The surrounding frame stays. */
export function OptionalImage({ onError, ...props }: ImageProps) {
  const [failed, setFailed] = useState<unknown>(null);
  if (failed !== null && failed === props.src) return null;
  return <Image {...props} onError={event => { setFailed(props.src); onError?.(event); }} />;
}
