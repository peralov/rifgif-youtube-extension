<script setup lang="ts">
import { onMounted } from "vue";
import logo from "../assets/rifgif.svg";
import { useSettings } from "./use-settings";

const { settings, ready, error, studioAddressVisible, load, update } = useSettings();
const frameRates = [8, 12, 15, 20, 25] as const;

onMounted(load);
</script>

<template>
	<header class="app-bar">
		<div class="rf-brand">
			<img
				alt=""
				:src="logo"
			/>
			RifGif YouTube
		</div>
	</header>
	<main class="settings">
		<form
			class="settings-form"
			aria-label="RifGif settings"
			@submit.prevent
		>
			<label class="settings__field">
				<span>Format</span>
				<select
					class="rf-field"
					:disabled="!ready"
					:value="settings.format"
					@change="update('format', ($event.target as HTMLSelectElement).value as 'gif' | 'webp')"
				>
					<option value="gif">GIF</option>
					<option value="webp">Animated WebP</option>
				</select>
			</label>
			<label class="settings__field">
				<span>Aspect ratio</span>
				<select
					class="rf-field"
					:disabled="!ready"
					:value="settings.aspectRatio"
					@change="
						update('aspectRatio', ($event.target as HTMLSelectElement).value as typeof settings.aspectRatio)
					"
				>
					<option value="source">Match video</option>
					<option value="16:9">16:9 landscape</option>
					<option value="4:3">4:3 landscape</option>
					<option value="1:1">1:1 square</option>
					<option value="9:16">9:16 portrait</option>
					<option value="custom">Custom crop</option>
				</select>
			</label>
			<label class="settings__field">
				<span>Longest edge</span>
				<select
					class="rf-field"
					:disabled="!ready"
					:value="settings.outputSize"
					@change="
						update('outputSize', Number(($event.target as HTMLSelectElement).value) as 320 | 480 | 640)
					"
				>
					<option value="320">320 px</option>
					<option value="480">480 px</option>
					<option value="640">640 px</option>
				</select>
			</label>
			<label class="settings__field">
				<span>Frame rate</span>
				<select
					class="rf-field"
					:disabled="!ready"
					:value="settings.frameRate"
					@change="
						update(
							'frameRate',
							Number(($event.target as HTMLSelectElement).value) as typeof settings.frameRate,
						)
					"
				>
					<option
						v-for="rate in frameRates"
						:key="rate"
						:value="rate"
					>
						{{ rate }} fps
					</option>
				</select>
			</label>
			<div class="settings__outputs">
				<label class="rf-check"
					><input
						type="checkbox"
						:checked="settings.downloadByDefault"
						@change="update('downloadByDefault', ($event.target as HTMLInputElement).checked)"
					/>
					<span>Download</span></label
				>
				<label class="rf-check"
					><input
						type="checkbox"
						:checked="settings.addToStudioByDefault"
						@change="update('addToStudioByDefault', ($event.target as HTMLInputElement).checked)"
					/>
					<span>Add to Studio</span></label
				>
			</div>
			<label
				v-if="studioAddressVisible"
				class="settings__field"
			>
				<span>Studio address on rifgif.com</span>
				<input
					class="rf-field"
					type="url"
					spellcheck="false"
					placeholder="https://rifgif.com/studio/"
					:value="settings.studioUrl"
					@change="update('studioUrl', ($event.target as HTMLInputElement).value)"
				/>
			</label>
		</form>
		<footer class="settings__footer rf-mono">0.2–30 s · 24 MiB per export</footer>
		<p
			v-if="error"
			class="rf-status"
			role="status"
			aria-live="polite"
		>
			{{ error }}
		</p>
	</main>
</template>
