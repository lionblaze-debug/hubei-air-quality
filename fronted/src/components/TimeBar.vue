<template>
  <footer class="timebar">
    <div class="tb-left">
      <input type="date" :value="state.date" :max="today" autocomplete="off" @change="onDate" />
      <button class="btn" :class="{ primary: state.isToday }" @click="useToday">实时</button>
    </div>

    <div class="tb-center">
      <div class="clock">{{ clockLabel }}</div>
      <input
        type="range"
        min="1"
        max="24"
        step="1"
        :value="state.hour"
        :disabled="state.isToday"
        @input="onHour"
      />
    </div>

    <div></div>
  </footer>
</template>

<script setup>
import { ref } from 'vue'
import { clockLabel, setDate, setHour, state, todayStr } from '../store'

const today = ref(todayStr())

function onDate(e) {
  const v = e.target.value
  if (v) setDate(v)
}

function useToday() {
  today.value = todayStr()
  setDate(today.value)
}

function onHour(e) {
  setHour(Number(e.target.value))
}
</script>
