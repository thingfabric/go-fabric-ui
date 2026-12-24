<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. Portions derived from shadcn/ui, Copyright 2023 shadcn, MIT. -->

<!-- Ported from openccu-loom assets/ui/src/lib/components/ui/Card.svelte:1-18 at b40b289a, which has
     the root of shadcn/ui's card (apps/www/registry/default/ui/card.tsx:5-18, shadcn-ui/ui at
     a2abc4ad) without its parts. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { cn } from "./utils";

  type Props = HTMLAttributes<HTMLDivElement> & { children?: Snippet };
  let { class: className, children, ...rest }: Props = $props();
</script>

<div
  class={cn("rounded-[var(--ha-radius-card)] border border-[var(--ha-divider-color)] bg-[var(--ha-card-background-color)] shadow-[var(--ha-elevation-card)]", className)}
  {...rest}
>
  {@render children?.()}
</div>
