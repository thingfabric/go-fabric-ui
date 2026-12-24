<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright (C) 2026 The go-fabric-ui Authors. -->

<!-- Renders one page under a fabric-ui context, as a host does. -->
<script lang="ts">
  import type { Component } from "svelte";
  import { provideFabricUI, type FabricUI } from "../lib/context";

  // pageProps are the page's own (an endpoint page's number).
  let { ui, page, pageProps = {} }: { ui: FabricUI; page: Component<any>; pageProps?: Record<string, unknown> } = $props();
  // The context is provided once, for the page's lifetime.
  // svelte-ignore state_referenced_locally
  provideFabricUI(ui);
  const Page = $derived(page);
</script>

<Page {...pageProps} />
