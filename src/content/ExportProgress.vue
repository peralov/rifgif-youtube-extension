<script setup lang="ts">
defineProps<{ label: string; percent?: number }>();
</script>

<template>
	<div class="export-progress">
		<div class="export-progress__label">
			<span role="status">{{ label }}</span>
			<span
				v-if="percent !== undefined"
				aria-hidden="true"
				>{{ percent }}%</span
			>
		</div>
		<progress
			max="100"
			:aria-label="label"
			:value="percent"
		></progress>
	</div>
</template>
