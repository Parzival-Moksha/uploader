'use client'

// The Menu button on the always-on rail: the same main menu Escape opens.

import { GameMenuButton } from '@/components/forge/GameMenuButton'
import { useGameMenu } from '@/lib/game-menu/menu-store'
import { keyShort } from '@/lib/controls/keybindings'
import { useControlCodes } from '@/lib/controls/use-keybindings'
import { playMenuSound } from '@/lib/game-menu/menu-sounds'

export function GameMenuRailButton() {
  const open = useGameMenu(s => s.phase === 'open')
  const menuCode = useControlCodes().menu
  const shortcut = menuCode ? keyShort(menuCode) : 'Esc'
  return (
    <GameMenuButton
      label="Menu"
      marker={shortcut}
      accent="#7DD3FC"
      active={open}
      aria-label={`Main menu (${shortcut})`}
      data-oasis-tooltip={`Menu (${shortcut})`}
      title={menuCode ? `Main menu (${shortcut}, or Esc when nothing else is open)` : 'Main menu (Esc when nothing else is open)'}
      data-rail-button="menu"
      className="oasis-tooltip"
      onClick={() => {
        const menu = useGameMenu.getState()
        if (menu.phase === 'open') {
          playMenuSound(menu.prefs.sound, 'close')
          menu.closeMenu()
        } else {
          menu.openMenu({ fromMouseLook: false })
        }
      }}
    />
  )
}
