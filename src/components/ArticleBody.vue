<template>
  <div class="article-body">
    <p v-for="(paragraph, index) in paragraphs" :key="index"><template v-for="(segment, part) in paragraph" :key="part"><strong v-if="segment.bold">{{ segment.text }}</strong><span v-else>{{ segment.text }}</span></template></p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { articleParagraphs } from '@/utils/articleBody'

const props = defineProps<{ content?: string }>()
const paragraphs = computed(() => articleParagraphs(props.content))
</script>

<style scoped>
.article-body { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.9; }
.article-body p { min-height: 1.9em; margin: 0; }
</style>
