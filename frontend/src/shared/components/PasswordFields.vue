<template>
  <!-- Contraseña nueva con su repetición: condiciones mínimas (las mismas que
       valida la API), barra de fortaleza orientativa y aviso si no coinciden.
       Se usa al crear la cuenta y al cambiar la contraseña. -->
  <div class="password-fields">
    <div class="form-group">
      <label :for="`${idPrefix}-password`">{{ label }}</label>
      <input
        :id="`${idPrefix}-password`"
        :value="password"
        type="password"
        class="form-input"
        autocomplete="new-password"
        :maxlength="policy.max_length || 128"
        :aria-describedby="`${idPrefix}-password-help`"
        required
        @input="$emit('update:password', $event.target.value)"
      />
      <div :id="`${idPrefix}-password-help`" class="password-strength" :data-level="strength">
        <template v-if="password">
          <div class="password-strength-bar" aria-hidden="true">
            <span v-for="n in 4" :key="n" :class="{ on: n <= Math.max(strength, 1) }"></span>
          </div>
          <div class="password-strength-label">
            Fortaleza: <strong>{{ STRENGTH_LABELS[strength] }}</strong>
          </div>
        </template>
        <ul class="password-checks">
          <li v-for="check in checks" :key="check.id" :class="{ ok: check.ok }">
            <span aria-hidden="true">{{ check.ok ? '✓' : '•' }}</span>
            {{ check.label }}<span class="sr-only">{{ check.ok ? ' (cumplida)' : ' (pendiente)' }}</span>
          </li>
        </ul>
      </div>
    </div>

    <div class="form-group">
      <label :for="`${idPrefix}-confirm`">Repetir {{ label.toLowerCase() }}</label>
      <input
        :id="`${idPrefix}-confirm`"
        :value="confirm"
        type="password"
        class="form-input"
        autocomplete="new-password"
        :aria-invalid="mismatch"
        required
        @input="$emit('update:confirm', $event.target.value)"
      />
      <div v-if="mismatch" class="password-mismatch" role="alert">Las contraseñas no coinciden.</div>
    </div>
  </div>
</template>

<script setup>
import { computed, watch } from 'vue';
import { useAuthStore } from '@/shared/stores/auth';
import { passwordChecks, passwordStrength, STRENGTH_LABELS } from '@/shared/utils/passwordPolicy';

const props = defineProps({
  password: { type: String, default: '' },
  confirm: { type: String, default: '' },
  // Datos de la cuenta: la contraseña no puede contenerlos.
  username: { type: String, default: '' },
  email: { type: String, default: '' },
  label: { type: String, default: 'Contraseña' },
  idPrefix: { type: String, default: 'pwd' }
});

const emit = defineEmits(['update:password', 'update:confirm', 'update:valid']);

const authStore = useAuthStore();
const policy = computed(() => authStore.config.password_policy || {});
const checks = computed(() => passwordChecks(props.password, {
  policy: policy.value, username: props.username, email: props.email
}));
// Mientras falte alguna condición, la barra no pasa de "Débil": un texto largo
// solo de letras puntúa alto pero la API lo rechaza.
const strength = computed(() => {
  const score = passwordStrength(props.password);
  return checks.value.every(c => c.ok) ? score : Math.min(score, 1);
});
// El aviso aparece recién cuando la repetición tiene algo escrito.
const mismatch = computed(() => Boolean(props.confirm) && props.confirm !== props.password);
const valid = computed(() => checks.value.every(c => c.ok) && props.confirm === props.password);

watch(valid, value => emit('update:valid', value), { immediate: true });
</script>

<style scoped>
.password-checks {
  list-style: none;
  margin: 4px 0 0;
  padding: 0;
  display: grid;
  gap: 2px;
}

.password-checks li {
  display: flex;
  gap: 6px;
  color: var(--text-muted);
}

.password-checks li.ok {
  color: var(--success);
}

.password-mismatch {
  margin-top: 6px;
  font-size: 12px;
  color: var(--danger);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
