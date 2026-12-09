declare module 'mammoth/mammoth.browser' {
  export interface MammothInput {
    arrayBuffer: ArrayBuffer
  }

  export interface MammothOptions {
    styleMap?: string[]
    includeDefaultStyleMap?: boolean
    convertImage?: unknown
  }

  export interface MammothMessage {
    type: string
    message: string
  }

  export interface MammothResult {
    value: string
    messages: MammothMessage[]
  }

  export function convertToHtml(
    input: MammothInput,
    options?: MammothOptions,
  ): Promise<MammothResult>
}
