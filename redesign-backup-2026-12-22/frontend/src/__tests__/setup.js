// The illustrated pages are large for jsdom: give every async query (findBy*, waitFor) longer than the
// 1 second default, so a busy machine does not fail a test that is only slow.
import { configure } from '@testing-library/react'

configure({ asyncUtilTimeout: 5000 })
