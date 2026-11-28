<script setup lang="ts">
import { computed } from 'vue';
import SiteFooter from './SiteFooter.vue';
import { labelHtml } from '../composables/formatLabel';
import { useLabels } from '../composables/useLocale';

const labels = useLabels();
const p = computed(() => labels.value.privacy);

const newsletterBody2 = computed(() =>
    labelHtml(p.value.newsletterBody2, {
        email: '<a href="mailto:hello@helloao.org">hello@helloao.org</a>',
    })
);
const separateBody = computed(() =>
    labelHtml(p.value.separateBody, {
        seedBible: '<a href="https://seedbible.org">seedbible.org</a>',
    })
);
const metaBody = computed(() =>
    labelHtml(p.value.metaBody, {
        email: '<a href="mailto:hello@helloao.org">hello@helloao.org</a>',
    })
);
</script>

<template>
    <div class="fuba-page fuba-legal">
        <main>
            <section class="hero legal-hero">
                <div class="shell">
                    <h1>{{ p.title }}</h1>
                    <p class="sub">{{ p.sub }}</p>
                </div>
            </section>

            <section class="section legal">
                <div class="shell">
                    <h2>{{ p.collectTitle }}</h2>
                    <p>{{ p.collectBody1 }}</p>
                    <p>{{ p.collectBody2 }}</p>
                    <p>{{ p.collectBody3 }}</p>

                    <h2>{{ p.notUseTitle }}</h2>
                    <p>{{ p.notUseBody1 }}</p>
                    <p>{{ p.notUseBody2 }}</p>

                    <h2>{{ p.contactTitle }}</h2>
                    <p>{{ p.contactBody }}</p>

                    <h2 id="newsletter">{{ p.newsletterTitle }}</h2>
                    <p>{{ p.newsletterBody1 }}</p>
                    <p v-html="newsletterBody2"></p>

                    <h2>{{ p.separateTitle }}</h2>
                    <p v-html="separateBody"></p>

                    <h2>{{ p.childrenTitle }}</h2>
                    <p>{{ p.childrenBody }}</p>

                    <h2>{{ p.changesTitle }}</h2>
                    <p>{{ p.changesBody }}</p>

                    <p class="legal-meta">
                        <span class="legal-meta-lead" v-html="metaBody"></span>
                        <span class="legal-meta-date">{{ p.metaDate }}</span>
                    </p>
                </div>
            </section>
        </main>

        <SiteFooter />
    </div>
</template>
