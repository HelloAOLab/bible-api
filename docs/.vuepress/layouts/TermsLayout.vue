<script setup lang="ts">
import ParentLayout from '@vuepress/theme-default/layouts/Layout.vue';
import TermsPage from '../components/TermsPage.vue';
</script>

<template>
    <ParentLayout>
        <template #page>
            <TermsPage />
        </template>
    </ParentLayout>
</template>
