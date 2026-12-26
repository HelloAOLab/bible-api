<script setup lang="ts">
import ParentLayout from '@vuepress/theme-default/layouts/Layout.vue';
import ExplorePage from '../components/ExplorePage.vue';
</script>

<template>
    <ParentLayout>
        <template #page>
            <ExplorePage />
        </template>
    </ParentLayout>
</template>
