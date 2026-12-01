<script setup lang="ts">
import ParentLayout from '@vuepress/theme-default/layouts/Layout.vue';
import PrivacyPage from '../components/PrivacyPage.vue';
</script>

<template>
    <ParentLayout>
        <template #page>
            <PrivacyPage />
        </template>
    </ParentLayout>
</template>
