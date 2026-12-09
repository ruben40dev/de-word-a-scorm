import type {
  MatchingPair,
  QuizOption,
  QuizQuestion,
  QuizQuestionType,
} from '../types/course'

function makeQuizId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`
}

export function createQuestionTemplate(type: QuizQuestionType): QuizQuestion {
  if (type === 'boolean') {
    return {
      id: makeQuizId('q'),
      type: 'boolean',
      prompt: 'Enunciado de Verdadero o Falso…',
      options: [
        { id: makeQuizId('opt'), text: 'Verdadero', correct: true },
        { id: makeQuizId('opt'), text: 'Falso', correct: false },
      ],
      explanation: '',
    }
  }
  if (type === 'matching') {
    return {
      id: makeQuizId('q'),
      type: 'matching',
      prompt: 'Relaciona cada concepto con su definición correspondiente:',
      options: [],
      pairs: [
        {
          id: makeQuizId('pair'),
          left: 'Concepto clave',
          right: 'Idea fundamental que resume el tema tratado',
        },
        {
          id: makeQuizId('pair'),
          left: 'Aplicación práctica',
          right: 'Caso real donde se utiliza el conocimiento',
        },
        {
          id: makeQuizId('pair'),
          left: 'Criterio de logro',
          right: 'Evidencia que confirma la comprensión del objetivo',
        },
      ],
      explanation: '',
    }
  }
  return {
    id: makeQuizId('q'),
    type,
    prompt: 'Escribe aquí la pregunta de evaluación…',
    options: [
      { id: makeQuizId('opt'), text: 'Opción correcta', correct: true },
      { id: makeQuizId('opt'), text: 'Opción distractora 1', correct: false },
      { id: makeQuizId('opt'), text: 'Opción distractora 2', correct: false },
    ],
    explanation: '',
  }
}

export function makeOption(index: number): QuizOption {
  return {
    id: makeQuizId('opt'),
    text: `Opción ${index}`,
    correct: false,
  }
}

export function makeMatchingPair(index: number): MatchingPair {
  return {
    id: makeQuizId('pair'),
    left: `Concepto ${index}`,
    right: `Definición ${index}`,
  }
}
