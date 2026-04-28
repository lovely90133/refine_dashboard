import { KanbanColumnSkeleton, ProjectCardSkeleton } from '@/components'
import { KanbanAddCardButton } from '@/components/tasks/kanban/add-card-button'
import { KanbanBoardContainer, KanbanBoard } from '@/components/tasks/kanban/board'
import { ProjectCardMemo } from '@/components/tasks/kanban/card'
import KanbanColumn from '@/components/tasks/kanban/column'
import KanbanItem from '@/components/tasks/kanban/item'
import { UPDATE_TASK_STAGE_MUTATION } from '@/graphql/mutations'
import { TASKS_QUERY, TASK_STAGES_QUERY } from '@/graphql/queries'
import { TaskStagesQuery, TasksQuery } from '@/graphql/types'
import { SearchOutlined } from '@ant-design/icons'
import { DragEndEvent } from '@dnd-kit/core'
import { useList, useNavigation, useUpdate, useNotification, useInvalidate } from '@refinedev/core'
import { GetFieldsFromList } from '@refinedev/nestjs-query'
import { Input, Select, Space, Tag, Button } from 'antd'
import React from 'react'

type Task = GetFieldsFromList<TasksQuery>
type TaskStage = GetFieldsFromList<TaskStagesQuery> & { tasks: Task[] }

const KANBAN_FILTERS_STORAGE_KEY = 'kanban_filters'

interface KanbanFilters {
  searchTerm?: string
  stageIds?: string[]
  completed?: boolean | null
  dueDateFrom?: string
  dueDateTo?: string
}

const loadKanbanFilters = (): KanbanFilters => {
  if (typeof window === 'undefined') return {}
  try {
    const saved = localStorage.getItem(KANBAN_FILTERS_STORAGE_KEY)
    return saved ? JSON.parse(saved) : {}
  } catch {
    return {}
  }
}

const saveKanbanFilters = (filters: KanbanFilters) => {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(KANBAN_FILTERS_STORAGE_KEY, JSON.stringify(filters))
  } catch {
    // ignore
  }
}

// 自定义事件名称，用于拖拽时通知详情弹窗更新
const TASK_STAGE_CHANGED_EVENT = 'kanban:task-stage-changed'

// 事件数据接口
interface TaskStageChangedEventDetail {
  taskId: string
  stageId: string | null | undefined
  isRollback?: boolean
}

// 触发自定义事件，通知详情弹窗更新阶段状态
const dispatchTaskStageChanged = (detail: TaskStageChangedEventDetail) => {
  if (typeof window !== 'undefined') {
    const event = new CustomEvent(TASK_STAGE_CHANGED_EVENT, { detail })
    window.dispatchEvent(event)
  }
}

const List = ({ children }: React.PropsWithChildren) => {
  const { replace } = useNavigation()
  const { open } = useNotification()
  const invalidate = useInvalidate()

  const [filters, setFilters] = React.useState<KanbanFilters>(() => loadKanbanFilters())

  const updateFilters = React.useCallback((newFilters: Partial<KanbanFilters>) => {
    setFilters(prev => {
      const updated = { ...prev, ...newFilters }
      saveKanbanFilters(updated)
      return updated
    })
  }, [])

  const clearFilters = React.useCallback(() => {
    const emptyFilters = {}
    setFilters(emptyFilters)
    saveKanbanFilters(emptyFilters)
  }, [])

  const { data: stages, isLoading: isLoadingStages } = useList<TaskStage>({
    resource: 'taskStages',
    filters: [
      {
        field: 'title',
        operator: 'in',
        value: ['TODO', 'IN PROGRESS', 'IN REVIEW', 'DONE']
      }
    ],
    sorters: [
      {
        field: 'createdAt',
        order: 'asc'
      }
    ],
    meta: {
      gqlQuery: TASK_STAGES_QUERY
    }
  })

  const apiFilters = React.useMemo(() => {
    const result: any[] = []

    if (filters.searchTerm) {
      result.push({
        field: 'title',
        operator: 'contains',
        value: filters.searchTerm
      })
    }

    if (filters.stageIds && filters.stageIds.length > 0) {
      const hasUnassigned = filters.stageIds.includes('unassigned')
      const normalStageIds = filters.stageIds.filter(id => id !== 'unassigned')
      
      if (normalStageIds.length > 0) {
        result.push({
          field: 'stageId',
          operator: 'in',
          value: normalStageIds
        })
      }
      
      // 注意：如果同时选择了 "Unassigned" 和其他阶段，需要使用 OR 条件
      // 但由于 GraphQL 限制，这里可能需要后端支持，暂时只处理简单情况
    }

    if (filters.completed !== undefined && filters.completed !== null) {
      result.push({
        field: 'completed',
        operator: 'eq',
        value: filters.completed
      })
    }

    return result
  }, [filters])

  const { data: tasks, isLoading: isLoadingTasks } = useList<GetFieldsFromList<TasksQuery>>({
    resource: 'tasks',
    sorters: [
      {
        field: 'dueDate',
        order: 'asc',
      }
    ],
    queryOptions: {
      enabled: !!stages,
    },
    pagination: {
      mode: 'off'
    },
    meta: {
      gqlQuery: TASKS_QUERY
    }
  })

  const { mutate: updateTask } = useUpdate();

  const filteredTasks = React.useMemo(() => {
    if (!tasks?.data) return []

    return tasks.data.filter((task) => {
      // 搜索词筛选
      if (filters.searchTerm) {
        const searchLower = filters.searchTerm.toLowerCase()
        const titleMatch = task.title?.toLowerCase().includes(searchLower)
        const descriptionMatch = task.description?.toLowerCase().includes(searchLower)
        if (!titleMatch && !descriptionMatch) {
          return false
        }
      }

      // 阶段筛选
      if (filters.stageIds && filters.stageIds.length > 0) {
        const hasUnassigned = filters.stageIds.includes('unassigned')
        const normalStageIds = filters.stageIds.filter(id => id !== 'unassigned')
        
        const taskStageId = task.stageId?.toString()
        const isUnassigned = task.stageId === null
        
        // 如果只选择了 Unassigned
        if (hasUnassigned && normalStageIds.length === 0) {
          if (!isUnassigned) return false
        }
        // 如果只选择了普通阶段
        else if (!hasUnassigned && normalStageIds.length > 0) {
          if (!taskStageId || !normalStageIds.includes(taskStageId)) return false
        }
        // 如果同时选择了 Unassigned 和普通阶段
        else if (hasUnassigned && normalStageIds.length > 0) {
          if (!isUnassigned && (!taskStageId || !normalStageIds.includes(taskStageId))) {
            return false
          }
        }
      }

      // 完成状态筛选
      if (filters.completed !== undefined && filters.completed !== null) {
        if (task.completed !== filters.completed) {
          return false
        }
      }

      return true
    })
  }, [tasks?.data, filters])

  const taskStages = React.useMemo(() => {
    if (!stages?.data) {
      return {
        unassignedStage: [],
        columns: []
      }
    }

    const unassignedStage = filteredTasks.filter((task) => task.stageId === null)

    const grouped: TaskStage[] = stages.data.map((stage) => ({
      ...stage,
      tasks: filteredTasks.filter((task) => task.stageId?.toString() === stage.id)
    }))
    
    return {
      unassignedStage,
      columns: grouped
    }
  }, [stages, filteredTasks])

  const handleAddCard = (args: { stageId: string}) => {
    const path = args.stageId === 'unassigned' 
      ? '/tasks/new'
      : `/tasks/new?stageId=${args.stageId}` 

      replace(path);
  }

  const handleOnDragEnd = (event: DragEndEvent) => {
    let stageId = event.over?.id as undefined | string | null
    const taskId = event.active.id as string
    const taskStageId = event.active.data.current?.stageId
    const taskTitle = event.active.data.current?.title

    if(taskStageId === stageId) return;

    const originalStageId = taskStageId === 'unassigned' ? null : taskStageId
    let targetStageId = stageId

    if(targetStageId === 'unassigned') {
      targetStageId = null
    }

    const getStageTitle = (id: string | null | undefined) => {
      if (id === null || id === 'unassigned') return 'Unassigned'
      return stages?.data?.find(s => s.id === id)?.title || id
    }

    // 立即通过自定义事件通知详情弹窗进行乐观更新
    // 这样弹窗中的阶段状态会立即同步，不需要等待 API 响应
    dispatchTaskStageChanged({
      taskId,
      stageId: targetStageId,
      isRollback: false
    })

    updateTask(
      {
        resource: 'tasks',
        id: taskId,
        values: {
          stageId: targetStageId,
        },
        successNotification: {
          message: '任务已移动',
          description: `"${taskTitle || '任务'}" 已成功移动到 "${getStageTitle(targetStageId)}"`,
          type: 'success',
        },
        errorNotification: (error) => ({
          message: '移动任务失败',
          description: `"${taskTitle || '任务'}" 未能移动到 "${getStageTitle(targetStageId)}"，已自动回滚到 "${getStageTitle(originalStageId)}"。\n\n错误: ${error?.message || '未知错误'}`,
          type: 'error',
        }),
        mutationMode: 'optimistic',
        meta: {
          gqlMutation: UPDATE_TASK_STAGE_MUTATION
        },
      },
      {
        onError: () => {
          // 失败时通过自定义事件通知详情弹窗回滚
          // 列表缓存由 refine 自动回滚
          dispatchTaskStageChanged({
            taskId,
            stageId: originalStageId,
            isRollback: true
          })
        },
        onSuccess: () => {
          // 成功时无效化缓存确保数据一致性
          // 这样详情弹窗会重新获取最新数据，确保与服务器一致
          invalidate({
            resource: 'tasks',
            id: taskId,
            invalidates: ['detail'],
          })
        },
      }
    )
  }

  const isLoading = isLoadingStages || isLoadingTasks

  const stageOptions = React.useMemo(() => {
    const options = [
      { label: 'Unassigned', value: 'unassigned' }
    ]
    
    stages?.data?.forEach(stage => {
      options.push({ label: stage.title, value: stage.id })
    })
    
    return options
  }, [stages?.data])

  const hasActiveFilters = filters.searchTerm || (filters.stageIds && filters.stageIds.length > 0) || filters.completed !== undefined

  if(isLoading) return <PageSkeleton />

  return (
    <>
      <div style={{ padding: '16px 32px', background: '#fff', borderBottom: '1px solid #f0f0f0' }}>
        <Space wrap size="middle" style={{ width: '100%' }}>
          <Input
            placeholder="搜索任务..."
            prefix={<SearchOutlined />}
            value={filters.searchTerm || ''}
            onChange={(e) => updateFilters({ searchTerm: e.target.value || undefined })}
            style={{ width: 300 }}
            allowClear
          />
          
          <Select
            mode="multiple"
            placeholder="筛选阶段..."
            value={filters.stageIds || []}
            onChange={(value) => updateFilters({ stageIds: value.length > 0 ? value : undefined })}
            options={stageOptions}
            style={{ width: 300 }}
            allowClear
          />
          
          <Select
            placeholder="完成状态..."
            value={filters.completed === undefined ? undefined : String(filters.completed)}
            onChange={(value) => {
              if (value === undefined) {
                updateFilters({ completed: undefined })
              } else {
                updateFilters({ completed: value === 'true' })
              }
            }}
            options={[
              { label: '全部', value: undefined },
              { label: '已完成', value: 'true' },
              { label: '未完成', value: 'false' },
            ]}
            style={{ width: 150 }}
            allowClear
          />
          
          {hasActiveFilters && (
            <Button onClick={clearFilters}>
              清除筛选
            </Button>
          )}
          
          {hasActiveFilters && (
            <Space size="small">
              {filters.searchTerm && (
                <Tag closable onClose={() => updateFilters({ searchTerm: undefined })}>
                  搜索: {filters.searchTerm}
                </Tag>
              )}
              {filters.stageIds && filters.stageIds.length > 0 && (
                <Tag closable onClose={() => updateFilters({ stageIds: undefined })}>
                  阶段: {filters.stageIds.length} 个
                </Tag>
              )}
              {filters.completed !== undefined && (
                <Tag closable onClose={() => updateFilters({ completed: undefined })}>
                  状态: {filters.completed ? '已完成' : '未完成'}
                </Tag>
              )}
            </Space>
          )}
        </Space>
      </div>
      
      <KanbanBoardContainer>
        <KanbanBoard onDragEnd={handleOnDragEnd}>
          <KanbanColumn
            id="unassigned"
            title={"unassigned"}
            count={taskStages.unassignedStage.length || 0}
            onAddClick={() => handleAddCard({ stageId: 'unassigned' })}
          >
            {taskStages.unassignedStage.map((task) => (
              <KanbanItem key={task.id} id={task.id}
                data={{ ...task, stageId: 'unassigned' }}
              >
                <ProjectCardMemo 
                  {...task}
                  dueDate={task.dueDate || undefined}
                />
              </KanbanItem>
            ))}

            {!taskStages.unassignedStage.length && (
              <KanbanAddCardButton 
                onClick={() => handleAddCard({ stageId: 'unassigned' })}
              />
            )}
          </KanbanColumn>

          {taskStages.columns?.map((column) => (
            <KanbanColumn
              key={column.id}
              id={column.id}
              title={column.title}
              count={column.tasks.length}
              onAddClick={() => handleAddCard({ stageId: column.id })}
            >
              {!isLoading && column.tasks.map((task) => (
                <KanbanItem key={task.id} id={task.id} data={task}>
                  <ProjectCardMemo 
                    {...task}
                    dueDate={task.dueDate || undefined}
                  />
                </KanbanItem>
              ))}
              {!column.tasks.length && (
                <KanbanAddCardButton 
                onClick={() => handleAddCard({ stageId: column.id })}
              />
              )}
            </KanbanColumn>
          ))}
        </KanbanBoard>
      </KanbanBoardContainer>
      {children}
    </>
  )
}

export default List

const PageSkeleton = () => {
  const columnCount = 6;
  const itemCount = 4;

  return (
    <KanbanBoardContainer>
      {Array.from({ length: columnCount }).map((_, index) => (
        <KanbanColumnSkeleton key={index}>
          {Array.from({length: itemCount}).map((_, index)=> (
           <ProjectCardSkeleton  key={index}/>
          ))}
        </KanbanColumnSkeleton>
      ))}
    </KanbanBoardContainer>
  )
}