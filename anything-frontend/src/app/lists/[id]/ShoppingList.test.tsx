import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { render, expandPageActions } from '@/__tests__/utils/test-utils'

type User = ReturnType<typeof userEvent.setup>

/** Clicks a floating action, expanding the dial first if the page has several. */
async function clickPageAction(user: User, name: string) {
  await expandPageActions(user)
  await user.click(screen.getByRole('button', { name }))
}

/** The floating action button is up — as a single pill or a collapsed dial. */
const PAGE_ACTIONS_UP = /^(Edit items|Complete list|Page actions)$/
import ShoppingListDetailPage from './page'
import { toast } from 'sonner'

// Mock the apiClient module
const mockListGet = jest.fn()
const mockListPut = jest.fn()
const mockItemsGet = jest.fn()
const mockItemsPost = jest.fn()
const mockItemsItemPut = jest.fn()
const mockItemsItemDelete = jest.fn()
const mockCompletePost = jest.fn()
const mockSuggestionsGet = jest.fn().mockResolvedValue([])
const mockItemsItemById: jest.Mock = jest.fn(() => ({ put: mockItemsItemPut, delete: mockItemsItemDelete }))
const mockById: jest.Mock = jest.fn(() => ({
  get: mockListGet,
  put: mockListPut,
  delete: jest.fn(),
  items: {
    get: mockItemsGet,
    post: mockItemsPost,
    byItemId: mockItemsItemById,
  },
  complete: { post: mockCompletePost },
  itemSuggestions: { get: mockSuggestionsGet },
}))

jest.mock('@/lib/apiClient', () => ({
  apiClient: {
    api: {
      checklists: {
        byId: (...args: unknown[]) => mockById(...args),
      },
      shoppingListRecommendations: {
        get: jest.fn().mockResolvedValue([]),
        search: {
          get: jest.fn().mockResolvedValue([]),
        },
      },
    },
  },
}))

// Mock next/navigation
const mockPush = jest.fn()
const mockBack = jest.fn()
const mockRouter = { push: mockPush, back: mockBack, replace: jest.fn() }
let mockEditParam = false
jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  useParams: () => ({ id: '1' }),
  usePathname: () => '/lists/1',
  useSearchParams: () => ({ get: (key: string) => (key === 'edit' && mockEditParam ? 'true' : null) }),
}))

// Mock toast
jest.mock('sonner', () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
  },
  Toaster: () => null,
}))

// type 1 = shopping list, so /lists/[id] renders the shopping view and edit mode.
const mockList = { id: 1, name: 'Groceries', type: 1, createdOn: '2024-01-01T00:00:00Z' }

// These used to test the old /shopping-lists/[id] page (now a redirect); they
// cover the shopping view and edit mode as /lists/[id] renders them.
describe('Shopping list on /lists/[id]', () => {
  afterEach(() => {
    mockEditParam = false
  })

  it('follows the ?edit= search param when it changes after mount', async () => {
    mockEditParam = false
    const { rerender } = render(<ShoppingListDetailPage />)
    expect(await screen.findByRole('button', { name: PAGE_ACTIONS_UP })).toBeInTheDocument()

    mockEditParam = true
    rerender(<ShoppingListDetailPage />)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Edit items' })).not.toBeInTheDocument())

    mockEditParam = false
    rerender(<ShoppingListDetailPage />)
    expect(await screen.findByRole('button', { name: PAGE_ACTIONS_UP })).toBeInTheDocument()
  })
  beforeEach(() => {
    jest.clearAllMocks()
    localStorage.setItem('user', JSON.stringify({ email: 'test@test.com', name: 'Test User', role: 'User' }))
    localStorage.setItem('accessToken', 'test-token')
    mockListGet.mockResolvedValue(mockList)
    mockListPut.mockResolvedValue(undefined)
    mockSuggestionsGet.mockResolvedValue([])
  })

  afterEach(() => {
    localStorage.clear()
  })

  it('should render list name from API', async () => {
    mockItemsGet.mockResolvedValue([])

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Groceries')).toBeInTheDocument()
    })
  })

  it('should display loading state', async () => {
    let resolveItems: (value: unknown[]) => void = () => {}
    mockItemsGet.mockImplementation(() => new Promise(resolve => { resolveItems = resolve }))

    render(<ShoppingListDetailPage />)

    expect(screen.getByText('Loading...')).toBeInTheDocument()

    // Resolve the promise so React can complete cleanup without hanging
    resolveItems([])
    await waitFor(() => {
      expect(screen.queryByText('Loading...')).not.toBeInTheDocument()
    })
  })

  it('should display error state', async () => {
    mockItemsGet.mockRejectedValue(new Error('API error'))

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText(/Couldn't load items/i)).toBeInTheDocument()
    })
  })

  it('should display empty state in view mode', async () => {
    mockItemsGet.mockResolvedValue([])

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('No items yet.')).toBeInTheDocument()
    })
  })

  it('should display items with toggle buttons', async () => {
    const mockItems = [
      { id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 },
      { id: 2, name: 'Bread', isChecked: false, shoppingListId: 1 },
      { id: 3, name: 'Eggs', isChecked: false, shoppingListId: 1 },
      { id: 4, name: 'Butter', isChecked: true, shoppingListId: 1 },
    ]
    mockItemsGet.mockResolvedValue(mockItems)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
      expect(screen.getByText('Bread')).toBeInTheDocument()
      expect(screen.getByText('Butter')).toBeInTheDocument()
    })

    // Unchecked items have "Check item" buttons
    const checkButtons = screen.getAllByRole('button', { name: 'Check item' })
    expect(checkButtons).toHaveLength(3)

    // Checked item has "Uncheck item" button
    expect(screen.getByRole('button', { name: 'Uncheck item' })).toBeInTheDocument()
  })

  it('should show the most recently checked item first among checked items', async () => {
    const mockItems = [
      { id: 1, name: 'Checked earlier', isChecked: true, shoppingListId: 1, modifiedOn: new Date('2024-01-01T00:00:00Z') },
      { id: 2, name: 'Unchecked', isChecked: false, shoppingListId: 1 },
      { id: 3, name: 'Checked latest', isChecked: true, shoppingListId: 1, modifiedOn: new Date('2024-01-03T00:00:00Z') },
    ]
    mockItemsGet.mockResolvedValue(mockItems)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Checked latest')).toBeInTheDocument()
    })

    const names = screen.getAllByRole('listitem').map((row) => row.textContent)
    expect(names).toEqual(['Unchecked', 'Checked latest', 'Checked earlier'])
  })

  it('should display amount and unit next to item name', async () => {
    const mockItems = [
      { id: 1, name: 'Milk', isChecked: false, shoppingListId: 1, amount: 2, unit: 'l' },
      { id: 2, name: 'Eggs', isChecked: false, shoppingListId: 1, amount: 12, unit: null },
    ]
    mockItemsGet.mockResolvedValue(mockItems)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    expect(screen.getByText('2 l')).toBeInTheDocument()
    expect(screen.getByText('12×')).toBeInTheDocument()
  })

  it('should toggle item check when checking an item', async () => {
    const user = userEvent.setup()
    const mockItems = [
      { id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 },
      { id: 2, name: 'Bread', isChecked: false, shoppingListId: 1 },
    ]
    mockItemsGet.mockResolvedValue(mockItems)
    mockItemsItemPut.mockResolvedValueOnce(undefined)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    const checkButtons = screen.getAllByRole('button', { name: 'Check item' })
    await user.click(checkButtons[0])

    await waitFor(() => {
      expect(mockItemsItemById).toHaveBeenCalledWith(1)
      expect(mockItemsItemPut).toHaveBeenCalledWith(expect.objectContaining({ name: 'Milk', isChecked: true }))
    })

    expect(mockCompletePost).not.toHaveBeenCalled()
  })

  it('should show error when check fails', async () => {
    const user = userEvent.setup()
    const mockItems = [{ id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 }]
    mockItemsGet.mockResolvedValue(mockItems)
    mockItemsItemPut.mockRejectedValueOnce(new Error('Server error'))

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Check item' }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to update item. Please try again.')
    })
  })

  it('should show error when toggling check fails', async () => {
    const user = userEvent.setup()
    const mockItems = [
      { id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 },
      { id: 2, name: 'Bread', isChecked: false, shoppingListId: 1 },
      { id: 3, name: 'Eggs', isChecked: false, shoppingListId: 1 },
      { id: 4, name: 'Butter', isChecked: false, shoppingListId: 1 },
    ]
    mockItemsGet.mockResolvedValue(mockItems)
    mockItemsItemPut.mockRejectedValueOnce(new Error('Server error'))

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    const checkButtons = screen.getAllByRole('button', { name: 'Check item' })
    await user.click(checkButtons[0])

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to update item. Please try again.')
    })
  })

  it('should switch to edit mode when edit button is clicked', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('No items yet.')).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')

    expect(screen.queryByRole('button', { name: 'Edit items' })).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText('Add an item...')).toBeInTheDocument()
  })

  it('should add an item in edit mode', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])
    mockItemsPost.mockResolvedValueOnce({ id: 5, name: 'Butter', isChecked: false, shoppingListId: 1 })

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: PAGE_ACTIONS_UP })).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')

    const input = screen.getByPlaceholderText('Add an item...')
    await user.type(input, 'Butter')

    await user.click(screen.getByRole('button', { name: 'Add item' }))

    await waitFor(() => {
      expect(mockItemsPost).toHaveBeenCalledWith(expect.objectContaining({ name: 'Butter' }))
    })

    expect(input).toHaveValue('')
  })

  it('should add an item with amount and unit', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])
    mockItemsPost.mockResolvedValueOnce({ id: 5, name: 'Milk', isChecked: false, shoppingListId: 1, amount: 2, unit: 'l' })

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: PAGE_ACTIONS_UP })).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')

    await user.type(screen.getByPlaceholderText('Add an item...'), 'Milk')
    await user.type(screen.getByPlaceholderText('Qty'), '2')
    await user.type(screen.getByPlaceholderText('Unit'), 'l')

    await user.click(screen.getByRole('button', { name: 'Add item' }))

    await waitFor(() => {
      expect(mockItemsPost).toHaveBeenCalledWith(expect.objectContaining({ name: 'Milk', amount: 2, unit: 'l' }))
    })
  })

  it('should not submit add item form when name is empty', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: PAGE_ACTIONS_UP })).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')

    await user.click(screen.getByRole('button', { name: 'Add item' }))

    expect(mockItemsPost).not.toHaveBeenCalled()
  })

  it('should show error when add item fails', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])
    mockItemsPost.mockRejectedValueOnce(new Error('Server error'))

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: PAGE_ACTIONS_UP })).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')

    await user.type(screen.getByPlaceholderText('Add an item...'), 'Eggs')
    await user.click(screen.getByRole('button', { name: 'Add item' }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to add item. Please try again.')
    })
  })

  it('should remove an item in edit mode', async () => {
    const user = userEvent.setup()
    const mockItems = [{ id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 }]
    mockItemsGet.mockResolvedValue(mockItems)
    mockItemsItemDelete.mockResolvedValueOnce(undefined)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')

    await user.click(screen.getByRole('button', { name: 'Remove item' }))

    await waitFor(() => {
      expect(mockItemsItemById).toHaveBeenCalledWith(1)
      expect(mockItemsItemDelete).toHaveBeenCalled()
    })
  })

  it('should show error when remove fails', async () => {
    const user = userEvent.setup()
    const mockItems = [{ id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 }]
    mockItemsGet.mockResolvedValue(mockItems)
    mockItemsItemDelete.mockRejectedValueOnce(new Error('Server error'))

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')
    await user.click(screen.getByRole('button', { name: 'Remove item' }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to remove item. Please try again.')
    })
  })

  it('should enter inline edit mode when item name is clicked in edit mode', async () => {
    const user = userEvent.setup()
    const mockItems = [{ id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 }]
    mockItemsGet.mockResolvedValue(mockItems)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')

    const itemName = screen.getByRole('button', { name: 'Milk' })
    await user.click(itemName)

    expect(screen.getByDisplayValue('Milk')).toBeInTheDocument()
  })

  it('should save renamed item when save icon is clicked', async () => {
    const user = userEvent.setup()
    const mockItems = [{ id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 }]
    mockItemsGet.mockResolvedValue(mockItems)
    mockItemsItemPut.mockResolvedValueOnce(undefined)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')
    await user.click(screen.getByRole('button', { name: 'Milk' }))

    const editInput = screen.getByDisplayValue('Milk')
    await user.clear(editInput)
    await user.type(editInput, 'Whole Milk')

    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(mockItemsItemPut).toHaveBeenCalledWith(expect.objectContaining({ name: 'Whole Milk', isChecked: false }))
    })
  })

  it('should save item with updated amount and unit', async () => {
    const user = userEvent.setup()
    const mockItems = [{ id: 1, name: 'Milk', isChecked: false, shoppingListId: 1, amount: 1, unit: 'l' }]
    mockItemsGet.mockResolvedValue(mockItems)
    mockItemsItemPut.mockResolvedValueOnce(undefined)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')
    await user.click(screen.getByRole('button', { name: /Milk/i }))

    const qtyInput = screen.getByDisplayValue('1')
    await user.clear(qtyInput)
    await user.type(qtyInput, '2')

    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(mockItemsItemPut).toHaveBeenCalledWith(expect.objectContaining({ name: 'Milk', amount: 2, unit: 'l' }))
    })
  })

  it('should cancel rename when Escape key is pressed', async () => {
    const user = userEvent.setup()
    const mockItems = [{ id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 }]
    mockItemsGet.mockResolvedValue(mockItems)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')
    await user.click(screen.getByRole('button', { name: 'Milk' }))

    expect(screen.getByDisplayValue('Milk')).toBeInTheDocument()

    await user.keyboard('{Escape}')

    expect(screen.queryByDisplayValue('Milk')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Milk' })).toBeInTheDocument()
  })

  it('should save renamed item when Enter key is pressed', async () => {
    const user = userEvent.setup()
    const mockItems = [{ id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 }]
    mockItemsGet.mockResolvedValue(mockItems)
    mockItemsItemPut.mockResolvedValueOnce(undefined)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')
    await user.click(screen.getByRole('button', { name: 'Milk' }))

    const editInput = screen.getByDisplayValue('Milk')
    await user.clear(editInput)
    await user.type(editInput, 'Skim Milk')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(mockItemsItemPut).toHaveBeenCalledWith(expect.objectContaining({ name: 'Skim Milk', isChecked: false }))
    })
  })

  it('should not show a success toast after saving an item', async () => {
    const user = userEvent.setup()
    const mockItems = [{ id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 }]
    mockItemsGet.mockResolvedValue(mockItems)
    mockItemsItemPut.mockResolvedValueOnce(undefined)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')
    await user.click(screen.getByRole('button', { name: 'Milk' }))

    const editInput = screen.getByDisplayValue('Milk')
    await user.clear(editInput)
    await user.type(editInput, 'Whole Milk')
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(mockItemsItemPut).toHaveBeenCalled()
    })

    expect(toast.success).not.toHaveBeenCalledWith('Item updated')
  })

  it('should show error when rename fails', async () => {
    const user = userEvent.setup()
    const mockItems = [{ id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 }]
    mockItemsGet.mockResolvedValue(mockItems)
    mockItemsItemPut.mockRejectedValueOnce(new Error('Server error'))

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')
    await user.click(screen.getByRole('button', { name: 'Milk' }))
    await user.keyboard('{Enter}')

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to update item. Please try again.')
    })
  })

  it('should show complete list button when all items are checked', async () => {
    const user = userEvent.setup()
    const mockItems = [
      { id: 1, name: 'Milk', isChecked: true, shoppingListId: 1 },
      { id: 2, name: 'Bread', isChecked: true, shoppingListId: 1 },
      { id: 3, name: 'Eggs', isChecked: true, shoppingListId: 1 },
      { id: 4, name: 'Butter', isChecked: true, shoppingListId: 1 },
    ]
    mockItemsGet.mockResolvedValue(mockItems)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Page actions' })).toBeInTheDocument()
    })
    await expandPageActions(user)
    expect(screen.getByRole('button', { name: 'Complete list' })).toBeEnabled()
  })

  it('should show complete list button when an item is checked and 5 or fewer remain unchecked', async () => {
    const user = userEvent.setup()
    const mockItems = [
      { id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 },
      { id: 2, name: 'Bread', isChecked: false, shoppingListId: 1 },
      { id: 3, name: 'Eggs', isChecked: false, shoppingListId: 1 },
      { id: 4, name: 'Butter', isChecked: false, shoppingListId: 1 },
      { id: 5, name: 'Cheese', isChecked: false, shoppingListId: 1 },
      { id: 6, name: 'Apples', isChecked: true, shoppingListId: 1 },
    ]
    mockItemsGet.mockResolvedValue(mockItems)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Page actions' })).toBeInTheDocument()
    })
    await expandPageActions(user)
    expect(screen.getByRole('button', { name: 'Complete list' })).toBeEnabled()
  })

  it('should hide complete list button when nothing is checked yet', async () => {
    const mockItems = [
      { id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 },
      { id: 2, name: 'Bread', isChecked: false, shoppingListId: 1 },
    ]
    mockItemsGet.mockResolvedValue(mockItems)

    render(<ShoppingListDetailPage />)

    // A single action renders as a labelled pill rather than the + dial.
    expect(await screen.findByRole('button', { name: 'Edit items' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Complete list' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Page actions' })).not.toBeInTheDocument()
  })

  it('should hide complete list button when more than 5 items remain unchecked', async () => {
    const mockItems = [
      { id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 },
      { id: 2, name: 'Bread', isChecked: false, shoppingListId: 1 },
      { id: 3, name: 'Eggs', isChecked: false, shoppingListId: 1 },
      { id: 4, name: 'Butter', isChecked: false, shoppingListId: 1 },
      { id: 5, name: 'Cheese', isChecked: false, shoppingListId: 1 },
      { id: 6, name: 'Pears', isChecked: false, shoppingListId: 1 },
      { id: 7, name: 'Apples', isChecked: true, shoppingListId: 1 },
    ]
    mockItemsGet.mockResolvedValue(mockItems)

    render(<ShoppingListDetailPage />)

    expect(await screen.findByRole('button', { name: 'Edit items' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Complete list' })).not.toBeInTheDocument()
  })

  it('should only offer recipe grouping when an item came from a recipe', async () => {
    mockItemsGet.mockResolvedValue([
      { id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 },
    ])

    const { unmount } = render(<ShoppingListDetailPage />)
    await screen.findByText('Milk')
    expect(screen.queryByRole('button', { name: 'Group by recipe' })).not.toBeInTheDocument()
    unmount()

    mockItemsGet.mockResolvedValue([
      { id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 },
      { id: 2, name: 'Eggs', isChecked: false, shoppingListId: 1, addedByRecipe: 'Omelette' },
    ])
    render(<ShoppingListDetailPage />)
    expect(await screen.findByRole('button', { name: 'Group by recipe' })).toBeInTheDocument()
  })

  it('should complete immediately without dialog when all items are checked', async () => {
    const user = userEvent.setup()
    const mockItems = [
      { id: 1, name: 'Milk', isChecked: true, shoppingListId: 1 },
      { id: 2, name: 'Bread', isChecked: true, shoppingListId: 1 },
    ]
    mockItemsGet.mockResolvedValue(mockItems)
    mockCompletePost.mockResolvedValueOnce(undefined)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Page actions' })).toBeInTheDocument()
    })

    await clickPageAction(user, 'Complete list')

    await waitFor(() => {
      expect(mockCompletePost).toHaveBeenCalledWith(expect.objectContaining({ markUnchecked: false }))
    })

    expect(toast.success).toHaveBeenCalledWith('Shopping list completed!')
    expect(screen.queryByText(/Complete shopping list\?/i)).not.toBeInTheDocument()
  })

  it('should sort checked items to the bottom', async () => {
    const mockItems = [
      { id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 },
      { id: 2, name: 'Bread', isChecked: true, shoppingListId: 1 },
      { id: 3, name: 'Eggs', isChecked: false, shoppingListId: 1 },
      { id: 4, name: 'Butter', isChecked: true, shoppingListId: 1 },
    ]
    mockItemsGet.mockResolvedValue(mockItems)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    const listItems = screen.getAllByRole('listitem')
    const itemTexts = listItems.map((item) => item.textContent)

    const milkIndex = itemTexts.findIndex((t) => t?.includes('Milk'))
    const eggsIndex = itemTexts.findIndex((t) => t?.includes('Eggs'))
    const breadIndex = itemTexts.findIndex((t) => t?.includes('Bread'))
    const butterIndex = itemTexts.findIndex((t) => t?.includes('Butter'))

    expect(milkIndex).toBeLessThan(breadIndex)
    expect(eggsIndex).toBeLessThan(breadIndex)
    expect(milkIndex).toBeLessThan(butterIndex)
    expect(eggsIndex).toBeLessThan(butterIndex)
  })

  it('should enter inline edit via keyboard in edit mode', async () => {
    const user = userEvent.setup()
    const mockItems = [{ id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 }]
    mockItemsGet.mockResolvedValue(mockItems)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByText('Milk')).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')

    const itemName = screen.getByRole('button', { name: 'Milk' })
    itemName.focus()
    await user.keyboard('{Enter}')

    expect(screen.getByDisplayValue('Milk')).toBeInTheDocument()
  })

  it('should complete the list with dialog - mark all complete', async () => {
    const user = userEvent.setup()
    const mockItems = [
      { id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 },
      { id: 2, name: 'Bread', isChecked: false, shoppingListId: 1 },
      { id: 9, name: 'Butter', isChecked: true, shoppingListId: 1 },
    ]
    mockItemsGet.mockResolvedValue(mockItems)
    mockCompletePost.mockResolvedValueOnce(undefined)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Page actions' })).toBeInTheDocument()
    })

    await clickPageAction(user, 'Complete list')

    await waitFor(() => {
      expect(screen.getByText(/Complete shopping list\?/i)).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Yes, mark all complete' }))

    await waitFor(() => {
      expect(mockCompletePost).toHaveBeenCalledWith(expect.objectContaining({ markUnchecked: true }))
    })

    expect(toast.success).toHaveBeenCalledWith('Shopping list completed!')
    expect(mockPush).not.toHaveBeenCalled()
  })

  it('should complete the list with dialog - keep unchecked items', async () => {
    const user = userEvent.setup()
    const mockItems = [
      { id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 },
      { id: 9, name: 'Butter', isChecked: true, shoppingListId: 1 },
    ]
    mockItemsGet.mockResolvedValue(mockItems)
    mockCompletePost.mockResolvedValueOnce(undefined)

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Page actions' })).toBeInTheDocument()
    })

    await clickPageAction(user, 'Complete list')

    await waitFor(() => {
      expect(screen.getByText(/Complete shopping list\?/i)).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'No, keep them' }))

    await waitFor(() => {
      expect(mockCompletePost).toHaveBeenCalledWith(expect.objectContaining({ markUnchecked: false }))
    })

    expect(toast.success).toHaveBeenCalledWith('Shopping list completed!')
  })

  it('should show error when complete fails', async () => {
    const user = userEvent.setup()
    const mockItems = [
      { id: 1, name: 'Milk', isChecked: false, shoppingListId: 1 },
      { id: 9, name: 'Butter', isChecked: true, shoppingListId: 1 },
    ]
    mockItemsGet.mockResolvedValue(mockItems)
    mockCompletePost.mockRejectedValueOnce(new Error('Server error'))

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Page actions' })).toBeInTheDocument()
    })

    await clickPageAction(user, 'Complete list')

    await waitFor(() => {
      expect(screen.getByText(/Complete shopping list\?/i)).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Yes, mark all complete' }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to complete list. Please try again.')
    })
  })

  const openEditMode = async (user: ReturnType<typeof userEvent.setup>, loadedItem?: string) => {
    render(<ShoppingListDetailPage />)
    // The page actions change once items load; wait for them so the click doesn't race it.
    if (loadedItem) await screen.findByText(loadedItem)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: PAGE_ACTIONS_UP })).toBeInTheDocument()
    })
    await clickPageAction(user, 'Edit items')
    return screen.findByPlaceholderText('Add an item...')
  }

  const milkSuggestion = { recommendationId: 1, name: 'Milk', suggestedAmount: 2, suggestedUnit: 'L', timesAdded: 4 }

  it('shows the list\'s usual items as soon as the add box is focused', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])
    mockSuggestionsGet.mockResolvedValue([milkSuggestion])

    await openEditMode(user)

    expect(await screen.findByRole('button', { name: 'Add Milk' })).toHaveTextContent('2 L')
    expect(mockSuggestionsGet).toHaveBeenCalledWith({ queryParameters: {} })
  })

  it('adds a suggestion with its suggested quantity in one tap', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])
    mockSuggestionsGet.mockResolvedValue([milkSuggestion])
    mockItemsPost.mockResolvedValueOnce({ id: 9, name: 'Milk', amount: 2, unit: 'L', isChecked: false, shoppingListId: 1 })

    const nameInput = await openEditMode(user)
    await user.type(nameInput, 'Mi')
    await user.click(await screen.findByRole('button', { name: 'Add Milk' }))

    await waitFor(() => {
      expect(mockItemsPost).toHaveBeenCalledWith({ name: 'Milk', amount: 2, unit: 'L' })
    })
    expect(nameInput).toHaveValue('')
    expect(document.activeElement).toBe(nameInput)
  })

  it('lets a typed quantity override the suggested one', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])
    mockSuggestionsGet.mockResolvedValue([milkSuggestion])
    mockItemsPost.mockResolvedValueOnce({ id: 9, name: 'Milk', isChecked: false, shoppingListId: 1 })

    const nameInput = await openEditMode(user)
    await user.type(screen.getByPlaceholderText('Qty'), '3')
    await user.click(nameInput)
    await user.click(await screen.findByRole('button', { name: 'Add Milk' }))

    await waitFor(() => {
      expect(mockItemsPost).toHaveBeenCalledWith({ name: 'Milk', amount: 3, unit: 'L' })
    })
  })

  it('fills the form instead of adding when the pencil is used', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])
    mockSuggestionsGet.mockResolvedValue([milkSuggestion])

    const nameInput = await openEditMode(user)
    await user.type(nameInput, 'Mi')
    await user.click(await screen.findByRole('button', { name: 'Adjust Milk before adding' }))

    expect(mockItemsPost).not.toHaveBeenCalled()
    expect(nameInput).toHaveValue('Milk')
    expect(screen.getByPlaceholderText('Qty')).toHaveValue(2)
    expect(screen.getByPlaceholderText('Unit')).toHaveValue('L')
  })

  it('adds the highlighted suggestion with arrow keys and Enter', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])
    mockSuggestionsGet.mockResolvedValue([milkSuggestion])
    mockItemsPost.mockResolvedValueOnce({ id: 9, name: 'Milk', isChecked: false, shoppingListId: 1 })

    const nameInput = await openEditMode(user)
    await screen.findByRole('button', { name: 'Add Milk' })
    await user.click(nameInput)
    await user.keyboard('{ArrowDown}{Enter}')

    await waitFor(() => {
      expect(mockItemsPost).toHaveBeenCalledWith({ name: 'Milk', amount: 2, unit: 'L' })
    })
  })

  it('does not suggest items already on the list, and says so on an exact match', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([{ id: 1, name: 'Milk', amount: 1, unit: 'L', isChecked: false, shoppingListId: 1 }])
    mockSuggestionsGet.mockResolvedValue([milkSuggestion])

    const nameInput = await openEditMode(user, 'Milk')
    await user.type(nameInput, 'milk')

    expect(await screen.findByText('Already on the list (1 L)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add Milk' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByDisplayValue('Milk')).toBeInTheDocument()
    expect(nameInput).toHaveValue('')
  })

  it('offers what was typed as the top suggestion and adds it in one tap', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])
    mockSuggestionsGet.mockResolvedValue([milkSuggestion])
    mockItemsPost.mockResolvedValueOnce({ id: 9, name: 'Mi', isChecked: false, shoppingListId: 1 })

    const nameInput = await openEditMode(user)
    await user.type(nameInput, 'Mi')

    await screen.findByRole('button', { name: 'Add Milk' })
    const options = screen.getAllByRole('option')
    expect(options[0]).toHaveTextContent('Add “Mi”')
    await user.click(screen.getByRole('button', { name: 'Add Mi' }))

    await waitFor(() => {
      expect(mockItemsPost).toHaveBeenCalledWith({ name: 'Mi', amount: null, unit: null })
    })
    expect(nameInput).toHaveValue('')
  })

  it('does not repeat the typed name when a suggestion already has it', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])
    mockSuggestionsGet.mockResolvedValue([milkSuggestion])

    const nameInput = await openEditMode(user)
    await user.type(nameInput, 'milk')

    expect(await screen.findByRole('button', { name: 'Add Milk' })).toBeInTheDocument()
    expect(screen.getAllByRole('option')).toHaveLength(1)
  })

  it('collapses Unit and the add button while the name box has focus', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])
    mockSuggestionsGet.mockResolvedValue([milkSuggestion])

    const nameInput = await openEditMode(user)
    const extras = () => screen.getByPlaceholderText('Unit').parentElement!
    await user.click(nameInput)
    expect(extras()).toHaveAttribute('inert')

    await user.click(screen.getByPlaceholderText('Qty'))
    expect(extras()).not.toHaveAttribute('inert')

    await user.click(nameInput)
    await user.type(nameInput, 'Mi')
    await user.click(await screen.findByRole('button', { name: 'Adjust Milk before adding' }))
    expect(extras()).not.toHaveAttribute('inert')
  })

  it('should focus name input after adding an item', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])
    mockItemsPost.mockResolvedValueOnce({ id: 5, name: 'Butter', isChecked: false, shoppingListId: 1 })

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: PAGE_ACTIONS_UP })).toBeInTheDocument()
    })

    await clickPageAction(user, 'Edit items')

    const nameInput = screen.getByPlaceholderText('Add an item...')
    await user.type(nameInput, 'Butter')
    await user.click(screen.getByRole('button', { name: 'Add item' }))

    await waitFor(() => {
      expect(mockItemsPost).toHaveBeenCalled()
    })

    expect(document.activeElement).toBe(nameInput)
  })

  it('should show More options button in header', async () => {
    mockItemsGet.mockResolvedValue([])

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More options' })).toBeInTheDocument()
    })
  })

  it('should not show Edit name option in context menu when not in edit mode', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More options' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'More options' }))

    await waitFor(() => {
      expect(screen.getByText('Delete list')).toBeInTheDocument()
    })

    expect(screen.queryByText('Edit name')).not.toBeInTheDocument()
  })

  it('should show Rename option in context menu', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More options' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'More options' }))

    await waitFor(() => {
      expect(screen.getByRole('menuitem', { name: 'Rename' })).toBeInTheDocument()
    })
  })

  it('should open rename dialog and save new name', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More options' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'More options' }))
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Edit list name' })).toBeInTheDocument()
    })

    const input = screen.getByRole('textbox', { name: 'Edit list name' })
    await user.clear(input)
    await user.type(input, 'New Name')

    await user.click(screen.getByRole('button', { name: 'Save list name' }))

    await waitFor(() => {
      expect(mockListPut).toHaveBeenCalledWith(expect.objectContaining({ name: 'New Name' }))
    })
  })

  it('should show error toast when rename fails', async () => {
    const user = userEvent.setup()
    mockItemsGet.mockResolvedValue([])
    mockListPut.mockRejectedValueOnce(new Error('Server error'))

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More options' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'More options' }))
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'Edit list name' })).toBeInTheDocument()
    })

    const input = screen.getByRole('textbox', { name: 'Edit list name' })
    await user.clear(input)
    await user.type(input, 'New Name')

    await user.click(screen.getByRole('button', { name: 'Save list name' }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to update list name. Please try again.')
    })

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })

  it('should delete list and navigate to lists when Delete list is selected from context menu', async () => {
    const user = userEvent.setup()
    const mockListDelete = jest.fn().mockResolvedValueOnce(undefined)
    mockById.mockReturnValue({
      get: mockListGet,
      put: mockListPut,
      delete: mockListDelete,
      items: {
        get: mockItemsGet,
        post: mockItemsPost,
        byItemId: mockItemsItemById,
      },
      complete: { post: mockCompletePost },
    })
    mockItemsGet.mockResolvedValue([])

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More options' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'More options' }))

    await waitFor(() => {
      expect(screen.getByText('Delete list')).toBeInTheDocument()
    })

    await user.click(screen.getByText('Delete list'))

    await waitFor(() => {
      expect(mockListDelete).toHaveBeenCalled()
    })

    expect(toast.success).toHaveBeenCalledWith('List deleted')
    expect(mockPush).toHaveBeenCalledWith('/lists')
  })

  it('should show error toast when delete list fails', async () => {
    const user = userEvent.setup()
    const mockListDelete = jest.fn().mockRejectedValueOnce(new Error('Server error'))
    mockById.mockReturnValue({
      get: mockListGet,
      put: mockListPut,
      delete: mockListDelete,
      items: {
        get: mockItemsGet,
        post: mockItemsPost,
        byItemId: mockItemsItemById,
      },
      complete: { post: mockCompletePost },
    })
    mockItemsGet.mockResolvedValue([])

    render(<ShoppingListDetailPage />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More options' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'More options' }))

    await waitFor(() => {
      expect(screen.getByText('Delete list')).toBeInTheDocument()
    })

    await user.click(screen.getByText('Delete list'))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to delete list. Please try again.')
    })
  })
})
