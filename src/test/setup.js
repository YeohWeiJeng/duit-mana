import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

// Unmount and clear the DOM after every test so queries in one test can
// never see another test's rendered output.
afterEach(() => {
  cleanup()
})
