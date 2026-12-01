<script setup lang="ts">
import ParentLayout from '@vuepress/theme-default/layouts/Layout.vue';
import ComparePage from '../components/ComparePage.vue';
</script>

<template>
    <ParentLayout>
        <template #page>
            <ComparePage />
        </template>
    </ParentLayout>
</template>
