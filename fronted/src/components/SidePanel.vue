<template>
  <aside class="side">
    <div class="side-head">
      <div class="side-title">湖北省空气污染可视化</div>
      <div class="side-sub">{{ state.isToday ? '实时' : state.date }} · {{ clockLabel }}</div>
    </div>

    <div class="tabs">
      <div class="tab" :class="{ active: tab === 'layer' }" @click="tab = 'layer'">图层</div>
      <div class="tab" :class="{ active: tab === 'poll' }" @click="tab = 'poll'">污染物</div>
    </div>

    <div v-if="tab === 'layer'" class="tab-body">
      <div
        v-for="v in VIEWS"
        :key="v.key"
        class="opt"
        :class="{ on: state.views[v.key] }"
        @click="state.views[v.key] = !state.views[v.key]"
      >
        <span>{{ v.label }}</span>
      </div>

      <div class="divider"></div>

      <div class="opt" :class="{ on: state.showCity }" @click="state.showCity = !state.showCity">
        <span>地级市边界</span>
      </div>
      <div class="opt" :class="{ on: state.showCounty }" @click="state.showCounty = !state.showCounty">
        <span>区县边界</span>
      </div>
    </div>

    <div v-else class="tab-body">
      <div
        v-for="p in POLLUTANTS"
        :key="p.key"
        class="opt"
        :class="{ on: state.pollutant === p.key }"
        @click="setPollutant(p.key)"
      >
        <span>{{ p.label }}</span>
        <span class="unit">{{ p.unit }}</span>
      </div>
    </div>
  </aside>
</template>

<script setup>
import { ref } from 'vue'
import { clockLabel, setPollutant, state } from '../store'
import { POLLUTANTS } from '../aqi'

const tab = ref('layer')

const VIEWS = [
  { key: 'station', label: '测站' },
  { key: 'heat', label: '热力图' },
  { key: 'wind', label: '风场' },
  { key: 'source', label: '污染源' },
]
</script>
