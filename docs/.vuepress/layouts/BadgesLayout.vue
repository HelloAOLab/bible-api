<script setup lang="ts">
import ParentLayout from '@vuepress/theme-default/layouts/Layout.vue';
import BadgesPage from '../components/BadgesPage.vue';
</script>

<template>
    <ParentLayout>
        <template #page>
            <BadgesPage />
        </template>
    </ParentLayout>
</template>
