<script setup lang="ts">
// One tab of <AppTabs>: `title` names it, and `no-code` marks an app that's
// set up from its settings screens alone. AppTabs reads both and draws the
// tab; this only holds the tab's content (markdown, written between the tags
// with blank lines around it).
defineProps<{ title: string; noCode?: boolean | string }>();
</script>

<template>
    <slot />
</template>
