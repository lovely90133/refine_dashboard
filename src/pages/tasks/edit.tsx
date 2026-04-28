import { useState, useEffect } from "react";

import { DeleteButton, useModalForm } from "@refinedev/antd";
import { useNavigation } from "@refinedev/core";

import {
  AlignLeftOutlined,
  FieldTimeOutlined,
  UsergroupAddOutlined,
} from "@ant-design/icons";
import { Modal } from "antd";

import {
  Accordion,
  DescriptionForm,
  DescriptionHeader,
  DueDateForm,
  DueDateHeader,
  StageForm,
  TitleForm,
  UsersForm,
  UsersHeader,
} from "@/components";
import { Task } from "@/graphql/schema.types";

import { UPDATE_TASK_MUTATION } from "@/graphql/mutations";

// 与 list.tsx 中定义的相同事件名称
const TASK_STAGE_CHANGED_EVENT = 'kanban:task-stage-changed'

// 事件数据接口（与 list.tsx 中定义的相同）
interface TaskStageChangedEventDetail {
  taskId: string
  stageId: string | null | undefined
  isRollback?: boolean
}

const TasksEditPage = () => {
  const [activeKey, setActiveKey] = useState<string | undefined>();
  
  // 用于存储乐观更新的阶段状态
  // 当从看板拖拽时，这个状态会立即更新，不需要等待 API 响应
  const [optimisticStageState, setOptimisticStageState] = useState<{
    stageId: string | null | undefined
    completed: boolean | undefined
  } | null>(null);

  // use the list method to navigate to the list page of the tasks resource from the navigation hook
  const { list } = useNavigation();

  // create a modal form to edit a task using the useModalForm hook
  // modalProps -> It's an instance of Modal that manages modal state and actions like onOk, onCancel, etc.
  // close -> It's a function that closes the modal
  // queryResult -> It's an instance of useQuery from react-query
  const { modalProps, close, queryResult } = useModalForm<Task>({
    // specify the action to perform i.e., create or edit
    action: "edit",
    // specify whether the modal should be visible by default
    defaultVisible: true,
    // specify the gql mutation to be performed
    meta: {
      gqlMutation: UPDATE_TASK_MUTATION,
    },
  });

  // 监听来自看板的自定义事件，实现拖拽时的乐观更新
  useEffect(() => {
    const handleTaskStageChanged = (event: Event) => {
      const customEvent = event as CustomEvent<TaskStageChangedEventDetail>
      const { taskId, stageId, isRollback } = customEvent.detail
      
      // 获取当前编辑的任务 ID
      const currentTaskId = queryResult?.data?.data?.id
      
      // 只有当事件中的 taskId 与当前编辑的任务匹配时才更新
      if (currentTaskId && taskId === currentTaskId) {
        if (isRollback) {
          // 回滚时清除乐观状态，让 queryResult 中的原始数据生效
          setOptimisticStageState(null)
        } else {
          // 乐观更新时设置新的阶段状态
          // 保持现有的 completed 状态不变
          const currentCompleted = optimisticStageState?.completed ?? queryResult?.data?.data?.completed
          setOptimisticStageState({
            stageId,
            completed: currentCompleted
          })
        }
      }
    }

    if (typeof window !== 'undefined') {
      window.addEventListener(TASK_STAGE_CHANGED_EVENT, handleTaskStageChanged)
      return () => {
        window.removeEventListener(TASK_STAGE_CHANGED_EVENT, handleTaskStageChanged)
      }
    }
  }, [queryResult?.data?.data?.id, optimisticStageState?.completed, queryResult?.data?.data?.completed])

  // 当 queryResult 中的数据更新时（例如 invalidate 后重新获取），清除乐观状态
  // 这样可以确保最终显示的是服务器返回的最新数据
  useEffect(() => {
    // 只有当 queryResult 有数据且不是 loading 状态时才清除乐观状态
    if (queryResult?.data?.data && !queryResult.isLoading) {
      // 这里我们不立即清除，而是让乐观状态保持到服务器响应回来
      // 这样可以避免闪烁
    }
  }, [queryResult?.data?.data, queryResult?.isLoading])

  // get the data of the task from the queryResult
  const { description, dueDate, users, title, stage } = queryResult?.data?.data ?? {};
  
  // 优先使用乐观更新的状态，如果没有则使用 queryResult 中的原始数据
  const stageId = optimisticStageState?.stageId ?? queryResult?.data?.data?.stageId;
  const completed = optimisticStageState?.completed ?? queryResult?.data?.data?.completed;

  const isLoading = queryResult?.isLoading ?? true;

  return (
    <Modal
      {...modalProps}
      className="kanban-update-modal"
      onCancel={() => {
        close();
        list("tasks", "replace");
      }}
      title={<TitleForm initialValues={{ title }} isLoading={isLoading} />}
      width={586}
      footer={
        <DeleteButton
          type="link"
          onSuccess={() => {
            list("tasks", "replace");
          }}
        >
          Delete card
        </DeleteButton>
      }
    >
      {/* Render the stage form */}
      <StageForm 
        isLoading={isLoading} 
        initialValues={{
          stageId: stageId,
          completed: completed
        }}
      />

      {/* Render the description form inside an accordion */}
      <Accordion
        accordionKey="description"
        activeKey={activeKey}
        setActive={setActiveKey}
        fallback={<DescriptionHeader description={description} />}
        isLoading={isLoading}
        icon={<AlignLeftOutlined />}
        label="Description"
      >
        <DescriptionForm
          initialValues={{ description }}
          cancelForm={() => setActiveKey(undefined)}
        />
      </Accordion>

      {/* Render the due date form inside an accordion */}
      <Accordion
        accordionKey="due-date"
        activeKey={activeKey}
        setActive={setActiveKey}
        fallback={<DueDateHeader dueData={dueDate} />}
        isLoading={isLoading}
        icon={<FieldTimeOutlined />}
        label="Due date"
      >
        <DueDateForm
          initialValues={{ dueDate: dueDate ?? undefined }}
          cancelForm={() => setActiveKey(undefined)}
        />
      </Accordion>

      {/* Render the users form inside an accordion */}
      <Accordion
        accordionKey="users"
        activeKey={activeKey}
        setActive={setActiveKey}
        fallback={<UsersHeader users={users} />}
        isLoading={isLoading}
        icon={<UsergroupAddOutlined />}
        label="Users"
      >
        <UsersForm
          initialValues={{
            userIds: users?.map((user) => ({
              label: user.name,
              value: user.id,
            })),
          }}
          cancelForm={() => setActiveKey(undefined)}
        />
      </Accordion>
    </Modal>
  );
};

export default TasksEditPage;