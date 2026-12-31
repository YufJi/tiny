import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import type { RegisterFn, SkylineComponentPorts } from '../../runtime/types'
import { registerSkylineButtonComponent } from './button'
import { registerSkylineCheckableComponents } from './checkable'
import { registerSkylineFormComponent } from './form'
import { registerSkylineLabelComponent } from './label'
import { registerSkylinePickerComponent } from './picker'
import { registerSkylineSliderComponent } from './slider'
import { registerSkylineSwitchComponent } from './switch'

export function registerSkylineFormComponents(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
  ports: SkylineComponentPorts,
): void {
  registerSkylineButtonComponent(space, register)
  registerSkylineSwitchComponent(space, register)
  registerSkylineCheckableComponents(space, register)
  registerSkylineSliderComponent(space, register, ports)
  registerSkylineFormComponent(space, register)
  registerSkylineLabelComponent(space, register)
  registerSkylinePickerComponent(space, register, ports)
}
