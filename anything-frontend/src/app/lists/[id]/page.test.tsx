import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { render, expandPageActions } from '@/__tests__/utils/test-utils'
import ListDetailPage from './page'

const mockGet = jest.fn()
const mockDelete = jest.fn()
const mockListPut = jest.fn()
const mockItemsGet = jest.fn()
const mockCompletePost = jest.fn()
const mockItemsReorderPut = jest.fn()
const mockItemsItemById: jest.Mock = jest.fn(() => ({ put: jest.fn(), delete: jest.fn() }))
const mockTemplatesGet = jest.fn()
const mockById: jest.Mock = jest.fn(() => ({
  get: mockGet,
  delete: mockDelete,
  put: mockListPut,
  items: { get: mockItemsGet, post: jest.fn(), byItemId: mockItemsItemById, reorder: { put: mockItemsReorderPut } },
  complete: { post: mockCompletePost },
  copyItemsToTemplate: { post: jest.fn() },
}))

jest.mock('@/lib/apiClient', () => ({
  apiClient: {
    api: {
      checklists: {
        byId: (...args: unknown[]) => mockById(...args),
        reorder: { put: jest.fn() },
        templates: { get: (...args: unknown[]) => mockTemplatesGet(...args) },
      },
    },
  },
}))

const mockPush = jest.fn()
const mockBack = jest.fn()
const mockReplace = jest.fn()
// Use a stable object reference so useRouter() returns the same object on every render,
// preventing infinite re-render loops caused by the useEffect dependency on router.
const mockRouter = { push: mockPush, back: mockBack, replace: mockReplace }
let mockEditParam = false
jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  useParams: () => ({ id: '1' }),
  useSearchParams: () => ({ get: (key: string) => (key === 'edit' && mockEditParam ? 'true' : null) }),
  usePathname: () => '/lists/1',
}))

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
  Toaster: () => null,
}))

jest.mock('@/hooks/useRecommendations', () => ({
  useRecommendations: () => ({ data: [] }),
}))

describe('ListDetailPage', () => {
  afterEach(() => {
    mockEditParam = false
  })

  it('follows the ?edit= search param when it changes after mount', async () => {
    const user = userEvent.setup()
    mockGet.mockResolvedValue({ id: 1, name: 'Groceries', type: 0 })
    mockEditParam = false
    const { rerender } = render(<ListDetailPage />)
    await waitFor(() => expect(screen.queryByRole('button', { name: /Edit items|Page actions/ })).toBeInTheDocument())
    await expandPageActions(user)
    expect(await screen.findByRole('button', { name: 'Edit items' })).toBeInTheDocument()

    mockEditParam = true
    rerender(<ListDetailPage />)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit items' })).not.toBeInTheDocument())

    mockEditParam = false
    rerender(<ListDetailPage />)
    await waitFor(() => expect(screen.queryByRole('button', { name: /Edit items|Page actions/ })).toBeInTheDocument())
    await expandPageActions(user)
    expect(await screen.findByRole('button', { name: 'Edit items' })).toBeInTheDocument()
  })
  beforeEach(() => {
    jest.clearAllMocks()
    localStorage.setItem('user', JSON.stringify({ email: 'test@test.com', name: 'Test User', role: 'User' }))
    localStorage.setItem('accessToken', 'test-token')
  })

  afterEach(() => { localStorage.clear() })

  it('renders ShoppingListView for Shopping type (type=1)', async () => {
    mockGet.mockResolvedValue({ id: 1, name: 'Grocery Run', type: 1 })
    mockItemsGet.mockResolvedValue([])
    render(<ListDetailPage />)
    await waitFor(() => {
      expect(screen.getByText('Grocery Run')).toBeInTheDocument()
    })
  })

  it('renders GeneralChecklistView for General type (type=0)', async () => {
    mockGet.mockResolvedValue({ id: 1, name: 'My Checklist', type: 0 })
    mockItemsGet.mockResolvedValue([])
    render(<ListDetailPage />)
    await waitFor(() => {
      expect(screen.getByText('My Checklist')).toBeInTheDocument()
    })
  })

  it('renders when list data is loading', () => {
    mockGet.mockImplementation(() => new Promise(() => {}))
    mockItemsGet.mockImplementation(() => new Promise(() => {}))
    render(<ListDetailPage />)
    expect(screen.getByText('List')).toBeInTheDocument()
  })

  it("says the list couldn't be loaded when it is unavailable", async () => {
    mockGet.mockRejectedValue(new Error('API error'))
    mockItemsGet.mockResolvedValue([])

    render(<ListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText("Couldn't load this list")).toBeInTheDocument()
    })
    // The views would otherwise render under an untitled page and report the
    // same failure a second time.
    expect(screen.queryByText('No items yet.')).not.toBeInTheDocument()
  })

  it('offers "Go shopping" in shopping-list edit mode and returns to the view', async () => {
    const user = userEvent.setup()
    mockGet.mockResolvedValue({ id: 1, name: 'Groceries', type: 1 })
    mockItemsGet.mockResolvedValue([])
    render(<ListDetailPage />)
    await user.click(await screen.findByRole('button', { name: 'Edit items' }))
    expect(mockPush).toHaveBeenCalledWith('?edit=true')

    await user.click(await screen.findByRole('button', { name: 'Go shopping' }))
    // Entered from the view, so leaving pops that entry rather than pushing another.
    expect(mockBack).toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: 'Edit items' })).toBeInTheDocument()
  })

  it('replaces the URL when "Go shopping" is used on a list opened in edit mode', async () => {
    const user = userEvent.setup()
    mockEditParam = true
    mockGet.mockResolvedValue({ id: 1, name: 'Groceries', type: 1 })
    mockItemsGet.mockResolvedValue([])
    render(<ListDetailPage />)
    await user.click(await screen.findByRole('button', { name: 'Go shopping' }))
    expect(mockReplace).toHaveBeenCalledWith('/lists/1')
    expect(mockBack).not.toHaveBeenCalled()
  })

  it('does not offer "Go shopping" for a general checklist in edit mode', async () => {
    mockEditParam = true
    mockGet.mockResolvedValue({ id: 1, name: 'Chores', type: 0 })
    mockItemsGet.mockResolvedValue([])
    render(<ListDetailPage />)
    await waitFor(() => expect(screen.getByText('Chores')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Go shopping' })).not.toBeInTheDocument()
  })

  it('shows Rename in action menu when not in edit mode', async () => {
    const user = userEvent.setup()
    mockGet.mockResolvedValue({ id: 1, name: 'My List', type: 1 })
    mockItemsGet.mockResolvedValue([])
    render(<ListDetailPage />)
    await waitFor(() => expect(screen.getByText('My List')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'More options' }))
    expect(screen.getByText('Rename')).toBeInTheDocument()
  })

  it('does not show "Add items to template" for a list without a source template', async () => {
    const user = userEvent.setup()
    mockGet.mockResolvedValue({ id: 1, name: 'My List', type: 1 })
    mockItemsGet.mockResolvedValue([])
    render(<ListDetailPage />)
    await waitFor(() => expect(screen.getByText('My List')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'More options' }))
    expect(screen.queryByText('Add items to template')).not.toBeInTheDocument()
  })

  it('shows "Add items to template" and opens the dialog for a list with a source template', async () => {
    const user = userEvent.setup()
    mockGet.mockResolvedValue({ id: 1, name: 'My List', type: 1, sourceTemplateId: 9 })
    mockItemsGet.mockResolvedValue([])
    mockTemplatesGet.mockResolvedValue([{ id: 9, name: 'Weekly Groceries', type: 1, itemCount: 0 }])
    render(<ListDetailPage />)
    await waitFor(() => expect(screen.getByText('My List')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'More options' }))
    await user.click(screen.getByText('Add items to template'))

    expect(await screen.findByText('Add items to “Weekly Groceries”')).toBeInTheDocument()
  })

  it('opens rename dialog and saves new list name', async () => {
    const user = userEvent.setup()
    mockGet.mockResolvedValue({ id: 1, name: 'Old Name', type: 1 })
    mockItemsGet.mockResolvedValue([])
    mockListPut.mockResolvedValue({ id: 1, name: 'New Name', type: 1 })
    render(<ListDetailPage />)
    await waitFor(() => expect(screen.getByText('Old Name')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'More options' }))
    await user.click(screen.getByText('Rename'))
    const input = await screen.findByRole('textbox', { name: 'Edit list name' })
    await user.clear(input)
    await user.type(input, 'New Name')
    await user.click(screen.getByRole('button', { name: 'Save list name' }))
    await waitFor(() => {
      expect(mockListPut).toHaveBeenCalledWith(expect.objectContaining({ name: 'New Name' }))
    })
  })
})
