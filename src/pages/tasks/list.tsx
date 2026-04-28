import { KanbanColumnSkeleton, ProjectCardSkeleton } from '@/components'
import { KanbanAddCardButton } from '@/components/tasks/kanban/add-card-button'
import { KanbanBoardContainer, KanbanBoard } from '@/components/tasks/kanban/board'
import { ProjectCardMemo } from '@/components/tasks/kanban/card'
import KanbanColumn from '@/components/tasks/kanban/column'
import KanbanItem from '@/components/tasks/kanban/item'
import { UPDATE_TASK_STAGE_MUTATION } from '@/graphql/mutations'
import { TASKS_QUERY, TASK_STAGES_QUERY } from '@/graphql/queries'
import { TaskStagesQuery, TasksQuery } from '@/graphql/types'
import { DragEndEvent } from '@dnd-kit/core'
import { useList, useNavigation, useUpdate, useNotification } from '@refinedev/core'
import { GetFieldsFromList } from '@refinedev/nestjs-query'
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

const List = ({ children }: React.PropsWithChildren) => {
  const { replace } = useNavigation()
  const { open } = useNotification()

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
      result.push({
        field: 'stageId',
        operator: 'in',
        value: filters.stageIds
      })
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
    filters: apiFilters.length > 0 ? apiFilters : undefined,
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

  const taskStages = React.useMemo(() => {
    if (!tasks?.data || !stages?.data) {
      return {
        unassignedStage: [],
        stages: []
      }
    }

    const unassignedStage = tasks.data.filter((task) => task.stageId === null)

    const grouped: TaskStage[] = stages.data.map((stage) => ({
      ...stage,
      tasks: tasks.data.filter((task) => task.stageId?.toString() === stage.id)
    }))
    
    return {
      unassignedStage,
      columns: grouped
    }
  }, [stages, tasks])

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
          // 乐观更新失败时，refine 会自动回滚缓存
          // 错误通知已经通过 errorNotification 配置
        },
        onSuccess: () => {
          // 成功通知已经通过 successNotification 配置
        },
      }
    )
  }

  const isLoading = isLoadingStages || isLoadingTasks

  if(isLoading) return <PageSkeleton />

  return (
    <>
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