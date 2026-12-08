<script setup lang="ts">
import { computed, onMounted, ref, useSlots, type VNode } from 'vue';
import AppTab from './AppTab.vue';

// Tabs that switch between one panel per app, such as the setup steps for
// each AI app on the "Use with AI" page:
//
// <AppTabs>
// <AppTab title="Claude" no-code>
//
// ...markdown...
//
// </AppTab>
// </AppTabs>
//
// The tabs are read from the slot's <AppTab> children while rendering, so the
// server-rendered page already has every tab (and the first panel shown).
// Each tab has an id (`app-claude-code`), so a link to #app-claude-code opens
// that tab.

const slots = useSlots();

/** The <AppTab> vnodes in the slot, skipping whitespace and comments. */
const flatten = (nodes: VNode[]): VNode[] =>
    nodes.flatMap((node) =>
        node.type === AppTab
            ? [node]
            : Array.isArray(node.children)
              ? flatten(node.children as VNode[])
              : []
    );

const slug = (title: string) =>
    `app-${title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')}`;

const tabs = computed(() =>
    flatten(slots.default?.() ?? []).map((node) => {
        const props = (node.props ?? {}) as Record<string, unknown>;
        const noCode = props.noCode ?? props['no-code'];
        return {
            node,
            title: String(props.title ?? ''),
            id: slug(String(props.title ?? '')),
            // A bare `no-code` attribute comes through as an empty string.
            noCode: noCode !== undefined && noCode !== false,
        };
    })
);

const active = ref(0);
const tabButtons = ref<HTMLButtonElement[]>([]);

function select(index: number, focus = false) {
    active.value = (index + tabs.value.length) % tabs.value.length;
    if (focus) {
        tabButtons.value[active.value]?.focus();
    }
}

function onKeydown(event: KeyboardEvent, index: number) {
    const moves: Record<string, number> = {
        ArrowRight: index + 1,
        ArrowLeft: index - 1,
        Home: 0,
        End: tabs.value.length - 1,
    };
    if (event.key in moves) {
        event.preventDefault();
        select(moves[event.key], true);
    }
}

onMounted(() => {
    const index = tabs.value.findIndex(
        (tab) => `#${tab.id}` === window.location.hash
    );
    if (index >= 0) {
        select(index);
    }
});
</script>

<template>
    <div class="app-tabs">
        <div class="app-tabs-list" role="tablist">
            <button
                v-for="(tab, i) in tabs"
                :id="tab.id"
                :key="tab.id"
                ref="tabButtons"
                type="button"
                role="tab"
                class="app-tabs-tab"
                :aria-selected="i === active"
                :aria-controls="`${tab.id}-panel`"
                :tabindex="i === active ? 0 : -1"
                @click="select(i)"
                @keydown="onKeydown($event, i)"
            >
                {{ tab.title }}
                <span v-if="tab.noCode" class="app-tabs-badge">No code</span>
            </button>
        </div>
        <div
            v-for="(tab, i) in tabs"
            :id="`${tab.id}-panel`"
            :key="tab.id"
            role="tabpanel"
            class="app-tabs-panel"
            :aria-labelledby="tab.id"
            :hidden="i !== active"
        >
            <component :is="tab.node" />
        </div>
    </div>
</template>

<style lang="scss">
.app-tabs {
    margin: 1.25rem 0 2rem;
}

.app-tabs-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.5rem;
}

.app-tabs-tab {
    display: inline-flex;
    gap: 0.4rem;
    align-items: center;
    padding: 0.55rem 0.75rem;
    border: none;
    border-bottom: 2px solid transparent;
    background: none;
    color: var(--vp-c-text-mute);
    font: inherit;
    cursor: pointer;

    &:hover {
        color: var(--vp-c-text);
    }

    &[aria-selected='true'] {
        border-bottom-color: var(--vp-c-accent);
        color: var(--vp-c-accent);
    }

    &:focus-visible {
        outline: 2px solid var(--vp-c-accent);
        outline-offset: -2px;
        border-radius: 6px;
    }
}

.app-tabs-badge {
    padding: 0.05rem 0.45rem;
    border-radius: 999px;
    background: var(--vp-c-accent-soft);
    color: var(--vp-c-accent);
    font-size: 0.75rem;
    font-weight: 600;
    white-space: nowrap;
}

.app-tabs-panel {
    margin-top: 0.5rem;
    padding: 0.25rem 1.25rem;
    border: 1px solid var(--vp-c-border);
    border-radius: 12px;
    background: var(--vp-c-bg-alt);

    &[hidden] {
        display: none;
    }
}
</style>
